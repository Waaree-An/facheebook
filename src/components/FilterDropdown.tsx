import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface FilterDropdownOption<Value extends string> {
  value: Value;
  label: string;
}

interface FilterDropdownProps<Value extends string> {
  id: string;
  labelId: string;
  value: Value;
  options: readonly FilterDropdownOption<Value>[];
  onChange: (value: Value) => void;
  disabled?: boolean;
  className?: string;
}

export function FilterDropdown<Value extends string>({
  id,
  labelId,
  value,
  options,
  onChange,
  disabled = false,
  className = '',
}: FilterDropdownProps<Value>) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex((option) => option.value === value)));
  const [opensAbove, setOpensAbove] = useState(false);
  const [menuMaxHeight, setMenuMaxHeight] = useState(288);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const activeSelectionIndex = Math.max(0, selectedIndex);
  const selectedOption = options[activeSelectionIndex];

  const openDropdown = (trigger: HTMLButtonElement) => {
    const bounds = trigger.getBoundingClientRect();
    const spaceAbove = bounds.top - 12;
    const spaceBelow = window.innerHeight - bounds.bottom - 12;
    const desiredHeight = Math.min(288, options.length * 44 + 8);
    const shouldOpenAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
    const availableSpace = shouldOpenAbove ? spaceAbove : spaceBelow;
    setOpensAbove(shouldOpenAbove);
    setMenuMaxHeight(Math.max(100, Math.min(288, availableSpace - 8)));
    setActiveIndex(activeSelectionIndex);
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !dropdownRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [isOpen]);

  const chooseOption = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setActiveIndex(index);
    setIsOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!isOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openDropdown(event.currentTarget);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      chooseOption(activeIndex);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      setIsOpen(false);
    }
  };

  return (
    <div className={`fb-filter-dropdown ${className}`.trim()} ref={dropdownRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
        aria-controls={`${id}-options`}
        aria-activedescendant={isOpen ? `${id}-option-${activeIndex}` : undefined}
        onClick={() => {
          if (isOpen) {
            setIsOpen(false);
          } else if (triggerRef.current) {
            openDropdown(triggerRef.current);
          }
        }}
        onKeyDown={handleKeyDown}
        className="fb-material-filter-select fb-filter-dropdown-trigger"
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {isOpen && (
        <div
          id={`${id}-options`}
          role="listbox"
          aria-labelledby={labelId}
          className={`fb-filter-dropdown-options${opensAbove ? ' is-above' : ''}`}
          style={{ maxHeight: `${menuMaxHeight}px` }}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            return (
              <div
                key={option.value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseOption(index)}
                className={`fb-filter-dropdown-option${isActive ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}`}
              >
                <span>{option.label}</span>
                {isSelected && <Check className="h-4 w-4" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
