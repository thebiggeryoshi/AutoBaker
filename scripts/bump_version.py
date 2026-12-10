#!/usr/bin/env python3
"""Increment the userscript's final numeric version component."""
import re
import sys
from pathlib import Path

path = Path(sys.argv[1] if len(sys.argv) > 1 else 'autobaker.user.js')
text = path.read_text(encoding='utf-8')
pattern = r'^(//\s*@version\s+)(\d+(?:\.\d+)+)(\s*)$'
matches = list(re.finditer(pattern, text, re.MULTILINE))
if len(matches) != 1:
    raise SystemExit('Expected exactly one numeric userscript version')
match = matches[0]
parts = match.group(2).split('.')
parts[-1] = str(int(parts[-1]) + 1)
text = text[:match.start(2)] + '.'.join(parts) + text[match.end(2):]
path.write_text(text, encoding='utf-8')
