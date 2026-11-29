// Document outline: every \section, \subsection … in the project, as a clickable list.
// Round 12: commented-out sections are greyed ("not in the PDF"); right-click a section to comment it out or bring it back.
import { regions } from './lib/comment-out.js';
export default {
  id: 'outline',
  name: 'Outline',
  description: 'A clickable list of the sections of your document in the side bar.',
  category: 'Navigation',
  activate(ctx) {
    const LEVEL = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };
    let box, timer;
    const draw = () => {
      if (!box) return;
      const files = ctx.project.files().filter(p => /\.tex$/i.test(p) && ctx.project.isText(p)), main = ctx.project.mainFile;
      files.sort((a, b) => (b === main) - (a === main));
      const rows = [];
      for (const file of files) {
        const text = ctx.project.read(file), lines = text.split('\n');
        // line ranges commented out by StochaTeX's markers
        const offs = []; { let o = 0; for (const l of lines) { offs.push(o); o += l.length + 1; } }
        const out = regions(text).map(r => [text.slice(0, r.from).split('\n').length - 1, text.slice(0, r.to).split('\n').length - 1]);
        lines.forEach((ln, i) => {
          const m = /^[^%]*?\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{(.*)/.exec(ln);
          if (!m) return;
          let title = m[2], depth = 1, end = 0;
          for (; end < title.length; end++) { if (title[end] === '{') depth++; else if (title[end] === '}' && --depth === 0) break; }
          title = title.slice(0, end).replace(/\\label\{[^}]*\}/g, '').replace(/\\[a-zA-Z]+\*?\s*\{([^{}]*)\}/g, '$1').replace(/[{}]/g, '').trim() || '(untitled)';
          const off = out.some(([a, b]) => i > a && i < b);
          const go = () => ctx.goto(file, i + 1);
          const b = ctx.h('button', { class: off ? 'ol-off' : '', style: { paddingLeft: 10 + (LEVEL[m[1]] - 1) * 12 + 'px', ...(off ? { opacity: '.5', fontStyle: 'italic' } : {}) }, title: `${file}:${i + 1}` + (off ? ' · commented out, not in the PDF' : '') + ' · right-click: comment out / bring back', onClick: go }, title, off ? ctx.h('span', { class: 'muted', style: { marginLeft: '6px', fontSize: '11px' } }, 'not in the PDF') : '');
          b.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const run = (id) => { go(); setTimeout(() => ctx.ui.runCommand(id), 80); };
            ctx.ui.menu(b, off ? [{ label: 'Bring it back (into the PDF)', onClick: () => run('comment.back') }]
              : [{ label: `Comment out this ${m[1]}`, onClick: () => run(m[1] === 'subsection' ? 'comment.subsection' : 'comment.section') },
                 { label: 'Comment out from here to the end', onClick: () => run('comment.toEnd') },
                 { label: 'Compile only this section (one-off PDF)', onClick: () => run('compile.thisSection') }]);
          });
          rows.push(b);
        });
      }
      box.replaceChildren(...(rows.length ? rows : [ctx.h('p', { class: 'muted', style: { padding: '0 10px' } }, 'No sections yet.')]));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(draw, 300); };
    ctx.ui.addPanel({ id: 'outline', title: 'Outline', icon: 'outline', render(el) { el.classList.add('side-list'); box = el; draw(); } });
    ctx.on('change', later); ctx.on('files', later); ctx.on('project', later);
    ctx.onDispose(() => clearTimeout(timer));
  },
};
