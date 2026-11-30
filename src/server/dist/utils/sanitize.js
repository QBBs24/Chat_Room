import sanitizeHtml from 'sanitize-html';
const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'a'];
export function sanitizeTipTapHtml(dirtyHtml) {
    return sanitizeHtml(dirtyHtml, {
        allowedTags: ALLOWED_TAGS,
        allowedAttributes: {
            a: ['href', 'target', 'rel'],
        },
        allowedSchemes: ['http', 'https', 'mailto'],
        allowedSchemesByTag: {
            a: ['http', 'https', 'mailto'],
        },
        transformTags: {
            a: (tagName, attribs) => ({
                tagName,
                attribs: {
                    ...attribs,
                    target: '_blank',
                    rel: 'noopener noreferrer nofollow',
                },
            }),
        },
    });
}
export function extractPlainText(html) {
    const withoutTags = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    const decoded = withoutTags
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'");
    // Remove a single trailing newline introduced by closing </p>
    return decoded.replace(/\n$/, '');
}
