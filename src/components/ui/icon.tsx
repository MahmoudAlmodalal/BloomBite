import type { SVGProps } from "react";
import { iconVectors } from "./icon-vectors";

export type IconName = keyof typeof iconVectors;
const sizes = { xs: 12, sm: 16, md: 20, lg: 24, xl: 32, "2xl": 48 } as const;

type IconProps = Omit<SVGProps<SVGSVGElement>, "name" | "children" | "width" | "height" | "viewBox"> & {
  name: IconName;
  size?: keyof typeof sizes;
  label?: string;
};

export function Icon({ name, size = "lg", label, ...props }: IconProps) {
  return (
    <svg
      {...props}
      width={sizes[size]}
      height={sizes[size]}
      viewBox="0 0 24 24"
      fill="none"
      focusable="false"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {iconVectors[name]}
    </svg>
  );
}
