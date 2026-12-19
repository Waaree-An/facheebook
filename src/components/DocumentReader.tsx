import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Expand, FileText, ListTree, Minus, Plus, Search, Shrink } from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import type { PDFDocumentProxy, RenderTask, TextLayer as PdfTextLayer } from 'pdfjs-dist';
import type { FileAttachment } from '../types';
import { formatBytes } from '../utils/storage';
import { getAttachmentFormat, isTextAttachment } from '../utils/documentFiles';

const PptxPreview = lazy(() => import('./PptxPreview').then((module) => ({ default: module.PptxPreview })));

interface DocumentReaderProps {
  file: FileAttachment;
}

const markdownSanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'u'],
  attributes: {
    ...defaultSchema.attributes,
    u: [],
    input: ['type', 'checked', 'disabled'],
  },
};

function textFromChildren(children: React.ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(textFromChildren).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(children)) {
    return textFromChildren(children.props.children);
  }
  return '';
}

function slugifyHeading(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

async function readAttachmentBytes(file: FileAttachment): Promise<Uint8Array> {
  if (!file.dataUrl) throw new Error('The original file is not available in this browser.');
  const response = await fetch(file.dataUrl);
  if (!response.ok) throw new Error('Could not read the original file. Try downloading it instead.');
  return new Uint8Array(await response.arrayBuffer());
}

function isImage(file: FileAttachment): boolean {
  return file.dataUrl?.startsWith('data:image/') === true
    || /^(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(getAttachmentFormat(file));
}

function isPdf(file: FileAttachment): boolean {
  return getAttachmentFormat(file) === 'pdf' || file.dataUrl?.startsWith('data:application/pdf') === true;
}

function isDocx(file: FileAttachment): boolean {
  return getAttachmentFormat(file) === 'docx';
}

function isPptx(file: FileAttachment): boolean {
  return getAttachmentFormat(file) === 'pptx';
}

export const DocumentReader: React.FC<DocumentReaderProps> = ({ file }) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pdfCanCopyText, setPdfCanCopyText] = useState<boolean | null>(null);
  const [textSelectionNotice, setTextSelectionNotice] = useState('');
  const [text, setText] = useState('');
  const [markdownSearch, setMarkdownSearch] = useState('');
  const [showMarkdownOutline, setShowMarkdownOutline] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [renderError, setRenderError] = useState('');
  const pendingMarkdownHeadingIdRef = useRef<string | null>(null);
  const pdfDocumentRef = useRef<PDFDocumentProxy | null>(null);
  const pdfJsRef = useRef<typeof import('pdfjs-dist') | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const textLayerRef = useRef<PdfTextLayer | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageSurfaceRef = useRef<HTMLDivElement>(null);
  const textLayerContainerRef = useRef<HTMLDivElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const pageContentRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pendingScrollDirectionRef = useRef<number | null>(null);
  const docxBodyRef = useRef<HTMLDivElement>(null);
  const docxStylesRef = useRef<HTMLDivElement>(null);

  const format = getAttachmentFormat(file);
  const markdown = format === 'md' || format === 'markdown';
  const pdf = isPdf(file);
  const docx = isDocx(file);
  const pptx = isPptx(file);
  const image = isImage(file);
  const plainText = isTextAttachment(file) && !markdown;

  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => setAvailableWidth(container.clientWidth));
    observer.observe(container);
    setAvailableWidth(container.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pdfDocument = pdfDocumentRef.current;
    pdfDocumentRef.current = null;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;
    textLayerRef.current?.cancel();
    textLayerRef.current = null;
    pdfJsRef.current = null;
    setLoadError('');
    setPreviewNotice('');
    setRenderError('');
    setPageCount(0);
    setPageNumber(1);
    setZoom(1);
    setPdfCanCopyText(null);
    setTextSelectionNotice('');
    setText('');
    setMarkdownSearch('');
    setShowMarkdownOutline(false);
    setCopiedMarkdown(false);

    if (!pdf && !docx && !pptx && !plainText && !markdown) {
      if (image && !file.dataUrl) setLoadError('The original image is not available in this browser.');
      setIsLoading(false);
      return () => { cancelled = true; void pdfDocument?.destroy(); };
    }
    if (pptx) {
      setIsLoading(false);
      return () => { cancelled = true; void pdfDocument?.destroy(); };
    }

    setIsLoading(true);
    const load = async () => {
      try {
        if ((pdf || docx) && !file.dataUrl && typeof file.textContent === 'string') {
          setText(file.textContent);
          setPreviewNotice('Only saved text is available here; the original document file is not stored on this device.');
        } else if (plainText || markdown) {
          if (typeof file.textContent === 'string') {
            if (!cancelled) setText(file.textContent);
          } else {
            const bytes = await readAttachmentBytes(file);
            if (!cancelled) setText(new TextDecoder().decode(bytes));
          }
        } else {
          const bytes = await readAttachmentBytes(file);
          if (cancelled) return;
          if (pdf) {
            const [pdfjs, worker] = await Promise.all([
              import('pdfjs-dist'),
              import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
            ]);
            if (cancelled) return;
            pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
            const task = pdfjs.getDocument({ data: bytes });
            const document = await task.promise;
            if (cancelled) {
              await document.destroy();
              return;
            }
            const permissions = await document.getPermissions();
            if (cancelled) {
              await document.destroy();
              return;
            }
            const canCopyText = !permissions || permissions.includes(pdfjs.PermissionFlag.COPY);
            pdfJsRef.current = pdfjs;
            pdfDocumentRef.current = document;
            setPdfCanCopyText(canCopyText);
            if (!canCopyText) setTextSelectionNotice('This PDF does not allow text copying.');
            setPageCount(document.numPages);
          } else if (docx && docxBodyRef.current && docxStylesRef.current) {
            const { renderAsync } = await import('docx-preview');
            if (cancelled) return;
            docxBodyRef.current.replaceChildren();
            docxStylesRef.current.replaceChildren();
            await renderAsync(bytes, docxBodyRef.current, docxStylesRef.current, {
              inWrapper: false,
              breakPages: true,
              renderHeaders: true,
              renderFooters: true,
            });
          }
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : 'This file could not be previewed.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      const document = pdfDocumentRef.current;
      pdfDocumentRef.current = null;
      textLayerRef.current?.cancel();
      textLayerRef.current = null;
      pdfJsRef.current = null;
      void document?.destroy();
    };
  }, [docx, file, image, markdown, pdf, plainText, pptx]);

  useEffect(() => {
    let cancelled = false;
    const document = pdfDocumentRef.current;
    const pdfjs = pdfJsRef.current;
    const canvas = canvasRef.current;
    const pageSurface = pageSurfaceRef.current;
    const textLayerContainer = textLayerContainerRef.current;
    if (!pdf || !document || !pdfjs || !canvas || !pageSurface || !textLayerContainer
      || !availableWidth || !pageCount || pdfCanCopyText === null) return;
    renderTaskRef.current?.cancel();
    textLayerRef.current?.cancel();
    textLayerRef.current = null;
    setRenderError('');
    if (pdfCanCopyText) setTextSelectionNotice('');
    const render = async () => {
      const renderCanvas = window.document.createElement('canvas');
      try {
        const page = await document.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.max(0.1, (availableWidth - 24) / baseViewport.width);
        const cssScale = fitScale * zoom;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const cssViewport = page.getViewport({ scale: cssScale });
        const pixelViewport = page.getViewport({ scale: cssScale * pixelRatio });
        const context = renderCanvas.getContext('2d');
        if (!context) throw new Error('This browser could not create a document canvas.');
        renderCanvas.width = Math.ceil(pixelViewport.width);
        renderCanvas.height = Math.ceil(pixelViewport.height);
        const task = page.render({ canvasContext: context, viewport: pixelViewport });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;
        const displayContext = canvas.getContext('2d');
        if (!displayContext) throw new Error('This browser could not create a document canvas.');
        pageSurface.style.width = `${cssViewport.width}px`;
        pageSurface.style.height = `${cssViewport.height}px`;
        canvas.width = renderCanvas.width;
        canvas.height = renderCanvas.height;
        canvas.style.width = `${cssViewport.width}px`;
        canvas.style.height = `${cssViewport.height}px`;
        displayContext.drawImage(renderCanvas, 0, 0);
        textLayerContainer.replaceChildren();
        const scrollDirection = pendingScrollDirectionRef.current;
        const pageContent = pageContentRef.current;
        if (scrollDirection && pageContent) {
          pageContent.scrollTop = scrollDirection > 0 ? 0 : pageContent.scrollHeight;
          pendingScrollDirectionRef.current = null;
        }
        if (pdfCanCopyText) {
          const textContent = await page.getTextContent();
          if (cancelled) return;
          if (textContent.items.length > 0) {
            const textLayer = new pdfjs.TextLayer({
              textContentSource: textContent,
              container: textLayerContainer,
              viewport: cssViewport,
            });
            textLayerRef.current = textLayer;
            await textLayer.render();
            if (cancelled) return;
            setTextSelectionNotice('');
          } else {
            setTextSelectionNotice('This page has no selectable text. It may be a scanned page.');
          }
        }
      } catch (error) {
        if (!cancelled && !(error instanceof Error && error.name === 'RenderingCancelledException')) {
          setRenderError(error instanceof Error ? error.message : 'This PDF page could not be rendered.');
        }
      } finally {
        renderCanvas.width = 0;
        renderCanvas.height = 0;
      }
    };
    void render();
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      textLayerRef.current?.cancel();
      textLayerRef.current = null;
    };
  }, [availableWidth, pageCount, pageNumber, pdf, pdfCanCopyText, zoom]);

  useEffect(() => {
    if (!isFullscreen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isFullscreen]);

  const readerClass = isFullscreen
    ? 'fixed inset-0 z-[70] flex h-[100dvh] flex-col bg-slate-100 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:p-4'
    : 'flex h-[72vh] min-h-[24rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100';

  const goToPage = (nextPage: number) => {
    const clampedPage = Math.max(1, Math.min(pageCount, nextPage));
    if (clampedPage === pageNumber) return;
    pendingScrollDirectionRef.current = clampedPage > pageNumber ? 1 : -1;
    setPageNumber(clampedPage);
  };

  const handlePdfWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!pdf || isLoading || !pageCount || event.deltaY === 0) return;
    const content = event.currentTarget;
    const atTop = content.scrollTop <= 1;
    const atBottom = content.scrollTop + content.clientHeight >= content.scrollHeight - 1;
    if (event.deltaY > 0 && atBottom && pageNumber < pageCount) {
      goToPage(pageNumber + 1);
    } else if (event.deltaY < 0 && atTop && pageNumber > 1) {
      goToPage(pageNumber - 1);
    }
  };

  const handlePdfTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const handlePdfTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || !pageCount || isLoading) return;
    const deltaY = start.y - touch.clientY;
    const deltaX = start.x - touch.clientX;
    if (Math.abs(deltaY) < 48 || Math.abs(deltaY) < Math.abs(deltaX)) return;
    const content = event.currentTarget;
    const atTop = content.scrollTop <= 1;
    const atBottom = content.scrollTop + content.clientHeight >= content.scrollHeight - 1;
    if (deltaY > 0 && atBottom && pageNumber < pageCount) goToPage(pageNumber + 1);
    if (deltaY < 0 && atTop && pageNumber > 1) goToPage(pageNumber - 1);
  };

  const markdownOutline = text
    .split('\n')
    .map((line) => line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/))
    .filter((match): match is RegExpMatchArray => Boolean(match))
    .map((match) => ({
      level: match[1].length,
      title: match[2].trim(),
      id: slugifyHeading(match[2].trim()),
    }));

  const filteredMarkdownOutline = markdownSearch.trim()
    ? markdownOutline.filter((heading) => (
      heading.title.toLowerCase().includes(markdownSearch.trim().toLowerCase())
    ))
    : markdownOutline;

  const markdownComponents: Components = {
    h1: ({ children }) => {
      const title = textFromChildren(children);
      return <h1 id={slugifyHeading(title)} className="mt-8 mb-4 scroll-mt-24 text-3xl font-black text-slate-950 first:mt-0">{children}</h1>;
    },
    h2: ({ children }) => {
      const title = textFromChildren(children);
      return <h2 id={slugifyHeading(title)} className="mt-7 mb-3 scroll-mt-24 text-2xl font-black text-slate-950">{children}</h2>;
    },
    h3: ({ children }) => {
      const title = textFromChildren(children);
      return <h3 id={slugifyHeading(title)} className="mt-6 mb-2 scroll-mt-24 text-xl font-bold text-slate-950">{children}</h3>;
    },
    h4: ({ children }) => {
      const title = textFromChildren(children);
      return <h4 id={slugifyHeading(title)} className="mt-5 mb-2 scroll-mt-24 text-lg font-bold text-slate-950">{children}</h4>;
    },
    h5: ({ children }) => {
      const title = textFromChildren(children);
      return <h5 id={slugifyHeading(title)} className="mt-4 mb-2 scroll-mt-24 font-bold text-slate-950">{children}</h5>;
    },
    h6: ({ children }) => {
      const title = textFromChildren(children);
      return <h6 id={slugifyHeading(title)} className="mt-4 mb-2 scroll-mt-24 text-sm font-bold uppercase text-slate-900">{children}</h6>;
    },
    p: ({ children }) => <p className="my-3 leading-7 text-slate-900">{children}</p>,
    ul: ({ children, className }) => (
      <ul className={`${className ?? ''} my-3 space-y-1 text-slate-900 ${className?.includes('contains-task-list') ? 'list-none pl-1' : 'list-disc pl-6'}`}>
        {children}
      </ul>
    ),
    ol: ({ children, className }) => <ol className={`${className ?? ''} my-3 list-decimal space-y-1 pl-6 text-slate-900`}>{children}</ol>,
    li: ({ children, className }) => <li className={`${className ?? ''} leading-7`}>{children}</li>,
    blockquote: ({ children }) => <blockquote className="my-4 border-l-4 border-emerald-600 bg-emerald-50 px-4 py-2 text-slate-900">{children}</blockquote>,
    a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2">{children}</a>,
    hr: () => <hr className="my-6 border-slate-200" />,
    table: ({ children }) => <div className="my-5 overflow-x-auto"><table className="w-full border-collapse text-left text-sm">{children}</table></div>,
    th: ({ children }) => <th className="border border-slate-200 bg-slate-100 px-3 py-2 font-bold text-slate-900">{children}</th>,
    td: ({ children }) => <td className="border border-slate-200 px-3 py-2 text-slate-900">{children}</td>,
    pre: ({ children }) => <pre className="my-4 overflow-x-auto rounded-xl bg-slate-950 p-4 text-sm leading-6 text-slate-100">{children}</pre>,
    code: ({ children, className }) => className
      ? <code className={`${className} text-inherit`}>{children}</code>
      : <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-sm text-rose-700">{children}</code>,
    input: ({ checked, disabled, type }) => (
      <input type={type} checked={Boolean(checked)} disabled={Boolean(disabled)} readOnly className="mr-2 align-middle accent-emerald-700" />
    ),
  };

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 1600);
    } catch {
      setPreviewNotice('Copy is not available in this browser.');
    }
  };

  const scrollToMarkdownHeading = (target: HTMLElement) => {
    const scrollContainer = pageContentRef.current;
    if (!scrollContainer) return;
    const top = target.getBoundingClientRect().top
      - scrollContainer.getBoundingClientRect().top
      + scrollContainer.scrollTop
      - 16;
    scrollContainer.scrollTo({ top, behavior: 'smooth' });
  };

  useLayoutEffect(() => {
    if (showMarkdownOutline || !pendingMarkdownHeadingIdRef.current) return;
    const headingId = pendingMarkdownHeadingIdRef.current;
    pendingMarkdownHeadingIdRef.current = null;
    const target = document.getElementById(headingId);
    if (target) scrollToMarkdownHeading(target);
  }, [showMarkdownOutline]);

  return (
    <section className={`${readerClass} ${pdf ? '' : 'fb-document-reader--light'}`} aria-label={`Document reader: ${file.name}`}>
      <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 sm:flex sm:items-center sm:justify-between sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:flex-1">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
            <FileText className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 sm:text-sm">{file.name}</p>
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {format || 'File'} · {formatBytes(file.sizeBytes)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsFullscreen((value) => !value)}
            className="ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            aria-label={isFullscreen ? 'Exit focus reading mode' : 'Enter focus reading mode'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit focus reading mode' : 'Enter focus reading mode'}
          >
            {isFullscreen ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
          </button>
          {markdown && (
            <button
              type="button"
              onClick={copyMarkdown}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              aria-label="Copy Markdown"
              title="Copy Markdown"
            >
              {copiedMarkdown ? <Check className="h-4 w-4 text-slate-700" /> : <Copy className="h-4 w-4" />}
            </button>
          )}
        </div>
        <div className="col-span-2 flex w-full flex-nowrap items-center justify-center gap-1 overflow-x-auto border-t border-slate-200 pt-2 sm:col-span-1 sm:w-auto sm:justify-end sm:gap-2 sm:overflow-visible sm:border-t-0 sm:pt-0">
          {markdown && (
            <button
              type="button"
              onClick={() => setShowMarkdownOutline((value) => !value)}
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${showMarkdownOutline ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'}`}
              aria-label="Toggle table of contents"
              aria-pressed={showMarkdownOutline}
              title="Table of contents"
            >
              <ListTree className="h-4 w-4" />
            </button>
          )}
          {pdf && file.dataUrl && (
            <>
              <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => goToPage(pageNumber - 1)}
                  disabled={pageNumber <= 1 || isLoading}
                  className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <label className="flex items-center gap-0.5 text-[10px] font-semibold text-slate-700 sm:gap-1 sm:text-xs">
                  <input
                    aria-label="PDF page number"
                    type="number"
                    min={1}
                    max={pageCount || 1}
                    value={pageNumber}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (Number.isInteger(value) && value >= 1 && value <= pageCount) goToPage(value);
                    }}
                    className="h-9 w-10 rounded-md border border-slate-200 text-center text-sm sm:w-14"
                  />
                  <span>of {pageCount || '—'}</span>
                </label>
                <button
                  type="button"
                  onClick={() => goToPage(pageNumber + 1)}
                  disabled={pageNumber >= pageCount || isLoading}
                  className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => setZoom((value) => Math.max(0.5, Math.round((value - 0.15) * 100) / 100))}
                  disabled={zoom <= 0.5}
                  className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                  aria-label="Zoom out"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-9 text-center text-[10px] font-semibold text-slate-600 sm:min-w-12 sm:text-xs">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((value) => Math.min(2.5, Math.round((value + 0.15) * 100) / 100))}
                  disabled={zoom >= 2.5}
                  className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                  aria-label="Zoom in"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  aria-label="Fit PDF to width"
                  title="Fit PDF to available width"
                  className="min-h-10 rounded-lg bg-emerald-50 px-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 sm:px-2 sm:text-xs"
                >
                  <span className="sm:hidden">Fit</span>
                  <span className="hidden sm:inline">Fit width</span>
                </button>
              </div>
            </>
          )}
          {docx && file.dataUrl && (
            <div className="flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setZoom((value) => Math.max(0.5, Math.round((value - 0.1) * 100) / 100))}
                disabled={zoom <= 0.5}
                className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                aria-label="Zoom out document"
                title="Zoom out document"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="min-w-10 text-center text-[10px] font-semibold text-slate-600 sm:min-w-12 sm:text-xs">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((value) => Math.min(2, Math.round((value + 0.1) * 100) / 100))}
                disabled={zoom >= 2}
                className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 sm:w-10"
                aria-label="Zoom in document"
                title="Zoom in document"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset document zoom"
                title="Reset document zoom to 100%"
                className="min-h-10 rounded-lg bg-emerald-50 px-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 sm:px-2 sm:text-xs"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      </header>

      <div
        ref={pageContentRef}
        className="fb-document-reader-content min-h-0 flex-1 overflow-auto p-2 sm:p-4"
        onWheel={handlePdfWheel}
        onTouchStart={handlePdfTouchStart}
        onTouchEnd={handlePdfTouchEnd}
      >
        {isLoading && (
          <div role="status" className="flex min-h-40 items-center justify-center text-sm font-semibold text-slate-600">
            <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-700" />
            Preparing preview…
          </div>
        )}
        {loadError && (
          <div role="alert" className="mx-auto my-4 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">Preview unavailable</p>
            <p className="mt-1">{loadError}</p>
            <p className="mt-1">{file.dataUrl ? 'Your original file is unchanged. Use Download original to open it with another app.' : 'The original file is not stored on this device.'}</p>
          </div>
        )}
        {previewNotice && (
          <p role="status" className="mx-auto my-3 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            {previewNotice}
          </p>
        )}
        {pdf && textSelectionNotice && (
          <p role="status" className="mx-auto my-3 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            {textSelectionNotice}
          </p>
        )}
        {renderError && (
          <div role="alert" className="mx-auto my-4 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">This PDF page could not be displayed.</p>
            <p className="mt-1">{renderError} You can still download the original file.</p>
          </div>
        )}
        {pdf && file.dataUrl && !loadError && (
          <div ref={canvasContainerRef} className="flex min-h-full justify-center">
            <div ref={pageSurfaceRef} className="fb-pdf-page relative mx-auto">
              <canvas
                ref={canvasRef}
                aria-label={`Page ${pageNumber} of ${pageCount}`}
                className={`h-fit max-w-none bg-white ${isLoading ? 'hidden' : ''}`}
              />
              <div ref={textLayerContainerRef} className="fb-pdf-text-layer" />
            </div>
          </div>
        )}
        {docx && file.dataUrl && !loadError && (
          <div className={`fb-docx-preview fb-preview-paper mx-auto max-w-5xl rounded-md p-3 shadow-sm sm:p-6 ${isLoading ? 'hidden' : ''}`}>
            <div ref={docxStylesRef} />
            <div ref={docxBodyRef} style={{ zoom }} />
          </div>
        )}
        {pptx && (
          <Suspense fallback={
            <div role="status" className="flex min-h-40 items-center justify-center text-sm font-semibold text-slate-600">
              <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-700" />
              Loading presentation reader…
            </div>
          }>
            <PptxPreview file={file} />
          </Suspense>
        )}
        {markdown && !loadError && !isLoading && (
          <div className="mx-auto flex max-w-6xl flex-col items-stretch gap-4 lg:flex-row lg:items-start">
            {showMarkdownOutline && (
              <aside className="sticky top-0 w-full shrink-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:w-64">
                <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-3">
                  <Search className="h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={markdownSearch}
                    onChange={(event) => setMarkdownSearch(event.target.value)}
                    placeholder="Search headings..."
                    className="min-w-0 flex-1 border-0 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                    aria-label="Search Markdown headings"
                  />
                </div>
                {filteredMarkdownOutline.length > 0 ? (
                  <nav className="max-h-[60vh] space-y-1 overflow-y-auto" aria-label="Table of contents">
                    {filteredMarkdownOutline.map((heading, index) => (
                      <button
                        key={`${heading.id}-${index}`}
                        type="button"
                        onClick={() => {
                          const target = document.getElementById(heading.id);
                          if (!target) return;
                          if (window.matchMedia('(max-width: 1023px)').matches) {
                            pendingMarkdownHeadingIdRef.current = heading.id;
                            setShowMarkdownOutline(false);
                          } else {
                            scrollToMarkdownHeading(target);
                          }
                        }}
                        className="block w-full rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                        style={{ paddingLeft: `${(heading.level - 1) * 10 + 8}px` }}
                      >
                        {heading.title}
                      </button>
                    ))}
                  </nav>
                ) : (
                  <p className="text-xs text-slate-500">No matching headings.</p>
                )}
              </aside>
            )}
            <article className="fb-markdown-document fb-preview-paper min-w-0 flex-1 rounded-2xl px-5 py-7 shadow-sm sm:px-10 sm:py-10">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkBreaks]}
                rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSanitizeSchema]]}
                components={markdownComponents}
              >
                {text}
              </ReactMarkdown>
            </article>
          </div>
        )}
        {(plainText || ((pdf || docx) && !file.dataUrl && typeof file.textContent === 'string')) && !loadError && !isLoading && (
          <pre className="fb-preview-paper mx-auto max-w-5xl whitespace-pre-wrap break-words rounded-xl p-4 font-mono text-sm leading-7 shadow-sm sm:p-6">
            {text}
          </pre>
        )}
        {image && !loadError && file.dataUrl && (
          <div className="flex min-h-full items-center justify-center">
            <img
              src={file.dataUrl}
              alt={file.name}
              className={`max-w-full object-contain ${isFullscreen ? 'max-h-[calc(100dvh-8rem)]' : 'max-h-[65vh]'}`}
            />
          </div>
        )}
        {!pdf && !docx && !pptx && !plainText && !markdown && !image && (
          <div className="mx-auto my-8 max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <FileText className="mx-auto h-10 w-10 text-emerald-700" />
            <h3 className="mt-3 font-bold text-slate-900">Preview not available for {format.toUpperCase() || 'this file'}</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              This format is not rendered in FacheeBook yet. Download the original and open it in a compatible app such as Microsoft Office or LibreOffice.
            </p>
            {!file.dataUrl && (
              <p className="mt-3 text-xs font-semibold text-rose-700">The original file is not available on this device.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
