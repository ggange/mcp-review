interface JsonLdScriptProps {
  data: object
  id?: string
}

/**
 * Serialize JSON-LD for embedding in a <script> tag. Escaping "<" keeps
 * user-provided text (server descriptions, reviews) from closing the tag.
 */
export function serializeJsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/**
 * JSON-LD structured data, rendered into the server HTML so every crawler sees
 * it without running JavaScript. A non-executable data block, so it never
 * blocks rendering (see node_modules/next/dist/docs/01-app/02-guides/json-ld.md).
 */
export function JsonLdScript({ data, id }: JsonLdScriptProps) {
  return (
    <script
      id={id || 'json-ld'}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  )
}
