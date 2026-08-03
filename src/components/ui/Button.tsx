import { type ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "glow";
  size?: "sm" | "md" | "lg";
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = "", variant = "primary", size = "md", children, ...props }, ref) => {
    const baseStyles =
      "relative inline-flex items-center justify-center font-bold rounded-2xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed active:scale-95";

    const variants = {
      primary:
        "bg-primary text-white hover:bg-primary-dark hover:shadow-[0_0_30px_rgba(124,58,237,0.4)]",
      secondary:
        "border border-border-default bg-white/5 text-text-secondary hover:border-border-strong hover:bg-white/10 hover:text-text-primary",
      ghost:
        "text-text-secondary hover:bg-white/5 hover:text-text-primary",
      danger:
        "bg-danger text-white hover:bg-red-600 hover:shadow-[0_0_30px_rgba(239,68,68,0.4)]",
      glow:
        "bg-primary text-white hover:shadow-[0_0_40px_rgba(124,58,237,0.5)] hover:scale-105",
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
