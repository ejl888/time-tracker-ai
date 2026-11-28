/** The text with the first match of the typed letters in a `<mark>`, ignoring case and the spaces around them. */
export function Highlight({ text, typed }: { text: string; typed: string }) {
  const letters = typed.trim()
  const at = letters ? text.toLowerCase().indexOf(letters.toLowerCase()) : -1
  if (at < 0) return text
  const end = at + letters.length
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  )
}
