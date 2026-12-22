import { useEffect, useRef, useState } from 'react'

/** True once the element has entered the viewport; stays true afterwards. */
export function useInView<E extends Element>() {
  const ref = useRef<E>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!ref.current) return
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      setSeen(true)
      io.disconnect()
    }, { threshold: 0.35 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])
  return [ref, seen] as const
}
