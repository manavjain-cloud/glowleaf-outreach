import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-all duration-200 cursor-pointer disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-[image:var(--grad-primary)] text-[#07100a] font-bold uppercase tracking-[0.12em] hover:scale-[1.02] hover:brightness-110 shadow-[0_10px_40px_-18px_rgba(141,187,120,0.9)]",
        secondary: "gl-glass text-fg hover:scale-[1.02] hover:border-line-strong hover:bg-elevated",
        ghost: "text-muted hover:text-fg hover:bg-white/5",
        danger: "border border-danger/40 text-danger hover:bg-danger/10 hover:scale-[1.02]",
        amber: "border border-amber/50 text-amber hover:bg-amber/10 hover:scale-[1.02]",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-5",
        lg: "h-12 px-7 text-[13px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
