#!/usr/bin/env python3
"""Build the two distributable pages from the source tree.

  dist/sprite-puppeteer.html   one self-contained file (CSS and scripts inlined) to share or open offline
  dist/artifact.html           page body for publishing as a claude.ai artifact next to css/ and js/

You never need to run this to use the tool: open index.html directly.
Run it after editing if you want a fresh single-file copy:  python3 tools/build.py
"""
import re, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'index.html').read_text(encoding='utf-8')
scripts = re.findall(r'<script src="([^"]+)"></script>', src)

def inline(html):
    css = (ROOT / 'css/app.css').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="css/app.css">', '<style>\n' + css + '</style>')
    body = '\n'.join((ROOT / s).read_text(encoding='utf-8') for s in scripts)
    first = html.index('<script src="'); last = html.rindex('</script>') + len('</script>')
    return html[:first] + '<script>\n' + body + '\n</script>' + html[last:]

# sample characters (js/data/<name>.js, loaded on demand) ride along in the one-file build as JSON the page reads when asked
def samples():
    out = []
    for p in sorted((ROOT / 'js/data').glob('*.js')):
        m = re.match(r'(?s)\s*/\*.*?\*/\s*\(window\.SAMPLE_DATA = window\.SAMPLE_DATA \|\| \{\}\)\.(\w+) =\n(.*);\s*$', p.read_text(encoding='utf-8'))
        if m: out.append(f'<script type="application/json" id="sample-{m.group(1)}">' + m.group(2).replace('</', '<\\/') + '</script>\n')
    return ''.join(out)

(ROOT / 'dist').mkdir(exist_ok=True)
one = inline(src); k = one.index('<script>\n'); one = one[:k] + samples() + one[k:]
(ROOT / 'dist/sprite-puppeteer.html').write_text(one, encoding='utf-8')

# artifact page: the publisher supplies doctype/html/head/body, so strip ours
art = src
for pat in [r'<!doctype html>\s*', r'<html[^>]*>\s*', r'</?head>\s*', r'<body>\s*', r'</body>\s*', r'</html>\s*', r'<meta [^>]*>\s*']:
    art = re.sub(pat, '', art, flags=re.I)
(ROOT / 'dist/artifact.html').write_text(art, encoding='utf-8')
print('built', len(scripts), 'scripts ->', 'dist/sprite-puppeteer.html', f"({(ROOT / 'dist/sprite-puppeteer.html').stat().st_size // 1024} KB)", '+ dist/artifact.html')
