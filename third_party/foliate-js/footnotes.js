const getTypes = el => new Set(el?.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type')?.split(' '))
const getRoles = el => new Set(el?.getAttribute?.('role')?.split(' '))

const isSuper = el => {
    if (el.matches('sup')) return true
    const { verticalAlign } = getComputedStyle(el)
    return verticalAlign === 'super'
        || verticalAlign === 'top'
        || verticalAlign === 'text-top'
        || /^\d/.test(verticalAlign)
}

const refTypes = ['biblioref', 'glossref', 'noteref']
const refRoles = ['doc-biblioref', 'doc-glossref', 'doc-noteref']
const isFootnoteReference = a => {
    const types = getTypes(a)
    const roles = getRoles(a)
    return {
        yes: refRoles.some(r => roles.has(r)) || refTypes.some(t => types.has(t)),
        maybe: () => !types.has('backlink') && !roles.has('doc-backlink')
            && (isSuper(a) || a.children.length === 1 && isSuper(a.children[0])
            || isSuper(a.parentElement)),
    }
}

const getReferencedType = el => {
    const types = getTypes(el)
    const roles = getRoles(el)
    return roles.has('doc-biblioentry') || types.has('biblioentry') ? 'biblioentry'
        : roles.has('definition') || types.has('glossdef') ? 'definition'
        : roles.has('doc-endnote') || types.has('endnote') || types.has('rearnote') ? 'endnote'
        : roles.has('doc-footnote') || types.has('footnote') ? 'footnote'
        : roles.has('note') || types.has('note') ? 'note' : null
}

const isInline = 'a, span, sup, sub, em, strong, i, b, small, big'
const isNumericMarker = a => /^(?:\[\s*\d+\s*\]|\d+)$/.test(a.textContent.trim())
const referenceId = a => a.id || a.closest('sup')?.id ||
    (a.previousElementSibling?.matches('a[id]:not([href])') ? a.previousElementSibling.id : '')
const hasBacklink = (note, id) => id && [...note.querySelectorAll('a[href]')].some(link => {
    const href = link.getAttribute('href')
    return href === `#${id}` || href === `#${encodeURIComponent(id)}`
})
const extractFootnote = (doc, anchor) => {
    let el = anchor(doc)
    if (!el?.matches) throw new Error('Failed to locate footnote content')
    const target = el
    while (el.matches(isInline)) {
        const parent = el.parentElement
        if (!parent) break
        el = parent
    }
    if (el === doc.body) {
        const sibling = target.nextElementSibling
        if (sibling && !sibling.matches(isInline)) return sibling
        throw new Error('Failed to extract footnote')
    }
    return el
}

export class FootnoteHandler extends EventTarget {
    detectFootnotes = true
    #showFragment(book, { index, anchor }, href) {
        const view = document.createElement('foliate-view')
        let rendered = false
        let loadError
        view.addEventListener('load', e => {
            try {
                const { doc } = e.detail
                const el = anchor(doc)
                if (!el) throw new Error('Failed to locate footnote content')
                const type = getReferencedType(el)
                const hidden = el?.matches?.('aside') && type === 'footnote'
                let range
                if (el.startContainer) {
                    range = el
                } else if (el.matches('li, aside')) {
                    range = doc.createRange()
                    range.selectNodeContents(el)
                } else if (el.closest('li')) {
                    range = doc.createRange()
                    range.selectNodeContents(el.closest('li'))
                } else {
                    range = doc.createRange()
                    range.selectNode(el)
                }
                const frag = range.extractContents()
                doc.body.replaceChildren()
                doc.body.appendChild(frag)
                const detail = { view, href, type, hidden, target: el }
                this.dispatchEvent(new CustomEvent('render', { detail }))
                rendered = true
            } catch (error) {
                loadError = error
            }
        }, { once: true })
        return view.open(book)
            .then(() => this.dispatchEvent(new CustomEvent('before-render', { detail: { view } })))
            .then(() => view.goTo(index))
            .then(() => {
                if (!rendered) throw loadError ?? new Error('Failed to load footnote')
            })
    }
    handle(book, e) {
        const { a, href, follow } = e.detail
        const { yes, maybe } = isFootnoteReference(a)
        if (yes || follow) {
            e.preventDefault()
            return Promise.resolve(book.resolveHref(href)).then(target =>
                this.#showFragment(book, target, href))
        }
        else if (this.detectFootnotes) {
            const superscript = maybe()
            const id = !superscript && isNumericMarker(a) ? referenceId(a) : ''
            if (!superscript && !id) return
            e.preventDefault()
            return Promise.resolve(book.resolveHref(href)).then(({ index, anchor }) => {
                const target = { index, anchor: doc => {
                    const note = extractFootnote(doc, anchor)
                    if (!superscript && !hasBacklink(note, id)) {
                        throw new Error('Numeric reference has no footnote backlink')
                    }
                    return note
                } }
                return this.#showFragment(book, target, href)
            })
        }
    }
}
