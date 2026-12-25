export interface Notice {
    title: string;
    /** Packages, licenses and links */
    note: string;
    /** The license, '' if there is none */
    text: string;
}

/** The parts of THIRD_PARTY_NOTICES.md */
export function parseNotices(markdown: string): Notice[] {
    return markdown
        .split(/^#{2,3} /m)
        .slice(1)
        .map((part) => {
            const [, title, note, text] = /^(.*)\n([^]*?)(?:```text\n([^]*)\n```\s*)?$/.exec(part)!;
            return { title: title!, note: note!.replace(/[`<>]/g, '').trim(), text: text ?? '' };
        })
        .filter(({ note }) => note);
}
