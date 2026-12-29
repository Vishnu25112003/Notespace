// A note as RTF, which Word, LibreOffice, Google Docs and phone office apps open, pictures included.
const HEADINGS = { H1: 40, H2: 32, H3: 26, H4: 24, H5: 22, H6: 22 }; // half points
const MARKS = { STRONG: '\\b', B: '\\b', EM: '\\i', I: '\\i', U: '\\ul', S: '\\strike', DEL: '\\strike', CODE: '\\f1' };
const ACCENT = [124, 108, 255];

const escape = text => text.replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\line ').replace(/\t/g, '\\tab ')
  .replace(/[^\x20-\x7e]/g, c => `\\u${(c.charCodeAt(0) << 16) >> 16}?`);

// `pictures`: Map of <img> -> { type: 'image/png' | 'image/jpeg', bytes, width, height, shownWidth, shownHeight } in pixels
export function toRtf(title, body, pictures) {
  const colors = [ACCENT];
  const color = css => {
    const rgb = css.match(/^rgba?\((\d+), (\d+), (\d+)/)?.slice(1).map(Number);
    if (!rgb) return '';
    let i = colors.findIndex(c => c.join() === rgb.join());
    if (i < 0) i = colors.push(rgb) - 1;
    return `\\cf${i + 1}`;
  };
  const paragraph = (format, text) => `{\\pard\\sa120${format} ${text}\\par}\n`;
  const picture = img => {
    const p = pictures.get(img);
    if (!p) return '';
    const hex = Array.from(p.bytes, b => b.toString(16).padStart(2, '0')).join('').replace(/.{128}/g, '$&\n');
    return `{\\pict\\${p.type === 'image/png' ? 'pngblip' : 'jpegblip'}\\picw${p.width}\\pich${p.height}\\picwgoal${p.shownWidth * 15}\\pichgoal${p.shownHeight * 15}\n${hex}}`;
  };
  const inline = node => {
    if (node.nodeType === 3) return escape(node.data);
    if (node.nodeName === 'BR') return '\\line ';
    if (node.nodeName === 'IMG') return picture(node);
    const inner = [...node.childNodes].map(inline).join('');
    const link = node.nodeName === 'A' && node.getAttribute('href');
    if (link) return `{\\field{\\*\\fldinst HYPERLINK "${escape(link.replace(/"/g, '%22'))}"}{\\fldrslt {\\ul\\cf1 ${inner}}}}`;
    const format = (MARKS[node.nodeName] || '') + (node.style?.color ? color(node.style.color) : '');
    return format ? `{${format} ${inner}}` : inner;
  };
  // `marker` is the bullet or number, for the first paragraph of a list item only
  const block = (node, indent = 0, marker = '') => {
    const margin = `\\li${indent}${marker ? '\\fi-360' : ''}`;
    const start = marker && `${marker}\\tab `;
    const name = node.nodeName;
    if (HEADINGS[name]) return paragraph(`${margin}\\sb200\\keepn\\b\\fs${HEADINGS[name]}`, start + inline(node));
    if (name === 'P') return paragraph(margin, start + inline(node));
    if (name === 'PRE') return paragraph(`${margin}\\f1`, start + inline(node));
    if (name === 'HR') return paragraph('\\brdrb\\brdrs\\brdrw10', '');
    if (name === 'IMG') return paragraph(margin, start + picture(node));
    if (name === 'BLOCKQUOTE') return blocks(node, indent + 360);
    if (name === 'UL') return [...node.children].map(li => blocks(li, indent + 360, '\\bullet')).join('');
    if (name === 'OL') return [...node.children].map((li, i) => blocks(li, indent + 360, `${(node.start || 1) + i}.`)).join('');
    if (node.nodeType === 3) return node.data.trim() ? paragraph(margin, start + escape(node.data)) : '';
    return blocks(node, indent, marker);
  };
  const blocks = (node, indent, marker) => [...node.childNodes].map((n, i) => block(n, indent, i ? '' : marker)).join('');

  const text = paragraph('\\brdrb\\brdrs\\brdrw30\\brdrcf1\\b\\fs52', escape(title)) + blocks(body);
  const table = colors.map(([r, g, b]) => `\\red${r}\\green${g}\\blue${b};`).join('');
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fswiss Arial;}{\\f1\\fmodern Courier New;}}{\\colortbl;${table}}\\paperw11906\\paperh16838\\margl1134\\margr1134\\margt1134\\margb1134\\fs22\n${text}}`;
}
