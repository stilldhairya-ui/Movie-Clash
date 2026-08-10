import { type InputHTMLAttributes, forwardRef } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = "", label, error, icon, id, ...props }, ref) => {
    return (
      <div className="space-y-2">
        {label && (
          <label
            htmlFor={id}
            className="block text-sm font-semibold text-text-secondary"
          >
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted">
              {icon}
            </div>
          )}
          <input
            ref={ref}
            id={id}
            className={`w-full rounded-none border border-white/20 bg-white/2 px-4 py-3 text-white placeholder:text-text-muted 
              transition-all duration-300 focus:border-[#0095ff]/60 focus:outline-none focus:shadow-[0_0_0_1px_rgba(0,149,255,0.35),0_0_20px_rgba(0,149,255,0.15)]
              hover:border-white/30 ${icon ? "pl-12" : ""} ${className}`}
            {...props}
          />
        </div>
        {error && (
          <p className="text-sm font-medium text-[#f87171]">{error}</p>
        )}
      </div>
    );
  }
);

Input.displayName = "Input";

export { Input };
export type { InputProps };
