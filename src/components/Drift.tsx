/**
 * The site's signature: display type with a slice that has drifted out of line.
 * Hovering (or focusing) the element, or a parent with `.reconcile`, puts it back.
 */
export function Drift({ children }: { children: string }) {
  return (
    <span className="drift" data-text={children}>
      <span>{children}</span>
    </span>
  )
}
