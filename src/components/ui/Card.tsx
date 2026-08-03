import { type HTMLAttributes, forwardRef } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "glass" | "hover";
}

const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className = "", variant = "default", children, ...props }, ref) => {
    const variants = {
      default:
        "rounded-3xl border border-border-subtle bg-bg-elevated",
      glass:
        "rounded-3xl glass",
      hover:
        "rounded-3xl border border-border-subtle bg-bg-elevated card-hover",
    };

    return (
      <div
        ref={ref}
        className={`${variants[variant]} p-6 ${className}`}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = "Card";

export { Card };
export type { CardProps };
