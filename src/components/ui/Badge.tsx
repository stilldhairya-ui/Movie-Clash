import { type HTMLAttributes, forwardRef } from "react";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "primary" | "secondary" | "neon" | "danger";
}

const Badge = forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className = "", variant = "default", children, ...props }, ref) => {
    const variants = {
      default:
        "bg-white/10 text-text-secondary border border-white/10",
      primary:
        "bg-[#0095ff]/15 text-[#0095ff] border border-[#0095ff]/30",
      secondary:
        "bg-[#f59e0b]/15 text-[#f59e0b] border border-[#f59e0b]/30",
      neon:
        "bg-[#0095ff]/15 text-[#0095ff] border border-[#0095ff]/30",
      danger:
        "bg-[#f87171]/15 text-[#f87171] border border-[#f87171]/30",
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
