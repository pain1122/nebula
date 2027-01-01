#!/usr/bin/env python3
"""Narrow add-on to the qualified editorial PDF transport; stdin to stdout."""
import re
import sys

def render(config: str) -> str:
    path = r'    location ~ "^/api/admin/articles/[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}/write-context$" {'
    anchor = '    location = /api/admin/articles/write-context {\n'
    if (len(config) > 65536 or config.count(anchor) != 1 or path in config
            or 'location = /api/admin/article-pdf-uploads' not in config
            or 'location = /panel/index.html' not in config
            or 'fastcgi_param PHP_VALUE "upload_max_filesize=2M\\npost_max_size=8M";' not in config):
        raise ValueError('Unexpected qualified gateway input')
    start = config.index(anchor)
    end = config.index('\n    }\n', start) + len('\n    }\n')
    existing = config[start:end]
    if ('fastcgi_param PHP_VALUE "upload_max_filesize=50M\\npost_max_size=52M";' not in existing
            or 'fastcgi_param SCRIPT_FILENAME $document_root/index.php;' not in existing
            or 'fastcgi_pass checkupino_php;' not in existing):
        raise ValueError('Unexpected write-context implementation')
    # The ULID is the same shape accepted by Laravel's whereUlid; no other routes match.
    edit = existing.replace(anchor, path+'\n',1)
    return config[:end]+'\n'+edit+config[end:]

if __name__ == '__main__':
    try: sys.stdout.write(render(sys.stdin.read(65537)))
    except ValueError as exc: sys.exit(str(exc))
