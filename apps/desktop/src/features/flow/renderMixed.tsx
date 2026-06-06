import { Fragment, type ReactNode } from "react";

const latinRunPattern =
  /([A-Za-z0-9][A-Za-z0-9 .\-_/]*[A-Za-z0-9]|[A-Za-z0-9])/g;

export function renderMixed(text: string, keyPrefix = "m"): ReactNode[] {
  return String(text)
    .split(latinRunPattern)
    .filter((part) => part !== "")
    .map((part, index) => {
      const key = `${keyPrefix}-${index}`;
      if (/^[A-Za-z0-9]/.test(part)) {
        return (
          <span className="en" key={key}>
            {part}
          </span>
        );
      }
      return <Fragment key={key}>{part}</Fragment>;
    });
}
