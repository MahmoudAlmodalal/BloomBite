import type { ComponentPropsWithRef } from "react";
import { Icon, type IconName } from "./icon";
import styles from "./button.module.css";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = Omit<ComponentPropsWithRef<"button">, "aria-busy"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  width?: "default" | "content" | "full";
  loading?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
};

export function Button({
  variant = "primary", size = "md", width = "default", type = "button",
  loading = false, disabled = false, leadingIcon, trailingIcon,
  className, children, ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      className={[styles.button, className].filter(Boolean).join(" ")}
      data-variant={variant}
      data-size={size}
      data-width={width}
      data-loading={loading ? "true" : undefined}
      aria-busy={loading || undefined}
      type={type}
      disabled={disabled || loading}
      data-disabled={disabled ? "true" : undefined}
    >
      {leadingIcon && <Icon name={leadingIcon} size="md" />}
      {children}
      {trailingIcon && <Icon name={trailingIcon} size="md" />}
    </button>
  );
}
