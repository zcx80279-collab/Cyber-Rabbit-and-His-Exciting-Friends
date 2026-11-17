import React, { memo } from 'react';

export const RabbitCheckbox = memo(function RabbitCheckbox({
  checked,
  onChange,
  label,
  className = '',
  disabled = false
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`rabbit-checkbox-container ${className} ${disabled ? 'opacity-50 cursor-default' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        className="rabbit-checkbox-input hidden"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
      <div className="rabbit-checkbox-wrapper flex items-center">
        <svg viewBox="0 0 48 55" className="rabbit-checkbox-icon w-6 h-6 stroke-current stroke-[1.8] fill-current">
          <path d="M14 23C10 12 10 3 14 3C18 3 19 15 19 21Q24 19 29 21C29 15 30 3 34 3C38 3 38 12 34 23C42 29 44 40 37 46C31 52 17 52 11 46C4 40 6 29 14 23Z"/>
        </svg>
      </div>
      {label && <span className="ml-2 text-sm">{label}</span>}
    </label>
  );
});
