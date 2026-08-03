import { type HTMLAttributes, forwardRef } from "react";

interface LoadingSpinnerProps extends HTMLAttributes<HTMLDivElement> {
  size?: "sm" | "md" | "lg";
}

const LoadingSpinner = forwardRef<HTMLDivElement, LoadingSpinnerProps>(
  ({ className = "", size = "md", ...props }, ref) => {
    const sizes = {
      sm: "h-5 w-5 border-2",
      md: "h-8 w-8 border-3",
      lg: "h-12 w-12 border-4",
    };

    return (
      <div
        ref={ref}
        className={`${sizes[size]} animate-spin rounded-full border-primary border-t-transparent ${className}`}
        {...props}
      />
    );
  }
);

LoadingSpinner.displayName = "LoadingSpinner";

export { LoadingSpinner };
export type { LoadingSpinnerProps };
