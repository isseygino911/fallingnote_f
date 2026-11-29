import { useId } from 'react';

/** The Tonika mark: piano keys inside a double ring. Every stroke stays one pixel wide at any size. */
export function Logo() {
  const clip = useId();
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <clipPath id={clip}>
        <circle cx="32" cy="32" r="25" />
      </clipPath>
      <circle className="logo-rim" cx="32" cy="32" r="30" />
      <circle cx="32" cy="32" r="25" />
      <g clipPath={`url(#${clip})`}>
        <path d="M14.5 6V58M21.5 6V58M28.5 6V58M35.5 6V58M42.5 6V58M49.5 6V58" />
        <path className="logo-black-keys" d="M12.5 6h4v27h-4zM19.5 6h4v27h-4zM33.5 6h4v27h-4zM40.5 6h4v27h-4zM47.5 6h4v27h-4z" />
      </g>
    </svg>
  );
}
