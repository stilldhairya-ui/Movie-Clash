import { type ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "glow";
  size?: "sm" | "md" | "lg";
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = "", variant = "primary", size = "md", children, ...props }, ref) => {
    const baseStyles =
      "relative inline-flex items-center justify-center font-bold border rounded-none transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95";

    const variants = {
      primary:
        "bg-white border-white text-[#050507] hover:bg-[#cbd5e1] hover:border-[#cbd5e1]",
      secondary:
        "border border-white/20 bg-white/5 text-text-secondary hover:border-white/40 hover:bg-white/10 hover:text-text-primary",
      ghost:
        "border border-transparent text-text-secondary hover:bg-white/5 hover:text-text-primary",
      danger:
        "border border-[#f87171]/40 bg-[#f87171]/10 text-[#f87171] hover:bg-[#f87171]/20 hover:border-[#f87171]/60",
      glow:
        "bg-white border-white text-[#050507] hover:shadow-[0_0_40px_rgba(0,149,255,0.35)] hover:scale-105",
    };

    const sizes = {
      sm: "px-4 py-2 text-sm",
      md: "px-6 py-2.5 text-sm",
      lg: "px-8 py-4 text-base",
    };

    return (
      <button
        ref={ref}
        className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";

export { Button };
export type { ButtonProps };
