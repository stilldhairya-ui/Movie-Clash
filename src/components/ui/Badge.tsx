import { type HTMLAttributes, forwardRef } from "react";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "primary" | "secondary" | "neon" | "danger";
}

const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className = "", variant = "default", children, ...props }, ref) => {
    const variants = {
      default:
        "bg-white/10 text-text-secondary border border-border-subtle",
      primary:
        "bg-primary/20 text-primary-light border border-primary/30",
      secondary:
        "bg-secondary/20 text-secondary border border-secondary/30",
      neon:
        "bg-neon/20 text-neon border border-neon/30",
      danger:
        "bg-danger/20 text-danger border border-danger/30",
    };

    return (
      <span
        ref={ref}
        className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${variants[variant]} ${className}`}
        {...props}
      >
        {children}
      </span>
    );
  }
);

Badge.displayName = "Badge";

export { Badge };
export type { BadgeProps };
