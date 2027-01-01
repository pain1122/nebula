#!/usr/bin/env python3
"""Render the narrow, already-qualified central panel bootstrap gateway change.

Only transforms stdin to stdout. No deployment, file writes, or process control.
Caddy must serve the exact approved panel assets; Nginx must embed that same index.
"""
import sys

NGINX_SNIPPET = r'''    # Narrow SPA shell: original approved index; per-request public owner bootstrap.
    location = /panel/index.html {
        ssi on;
        ssi_silent_errors on;
        add_header Cache-Control "private, no-store, max-age=0" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        try_files $uri =404;
    }
    location = /__site_appearance_bootstrap {
        internal;
        fastcgi_pass_request_headers off;
        fastcgi_pass_request_body off;
        fastcgi_param REQUEST_METHOD GET;
        fastcgi_param QUERY_STRING "";
        fastcgi_param REQUEST_URI /api/site-appearance/bootstrap;
        fastcgi_param DOCUMENT_URI /index.php;
        fastcgi_param SCRIPT_NAME /index.php;
        fastcgi_param SCRIPT_FILENAME $document_root/index.php;
        fastcgi_param DOCUMENT_ROOT $document_root;
        fastcgi_param SERVER_PROTOCOL $server_protocol;
        fastcgi_param HTTPS $preview_https if_not_empty;
        fastcgi_param HTTP_HOST $http_host;
        fastcgi_param SERVER_NAME $host;
        fastcgi_param SERVER_PORT $server_port;
        fastcgi_param REMOTE_ADDR $remote_addr;
        fastcgi_param REDIRECT_STATUS 200;
        fastcgi_param PHP_VALUE "upload_max_filesize=2M\npost_max_size=8M";
        fastcgi_pass checkupino_php;
    }

'''

def nginx(before: str) -> str:
    anchor = '    location / {\n'
    if (before.count(anchor) != 1 or 'location = /panel/index.html' in before
            or 'location = /__site_appearance_bootstrap' in before
            or 'upstream checkupino_php {' not in before
            or 'root /var/www/public;' not in before
            or '$preview_https' not in before
            or 'location = /api/admin/article-pdf-uploads' not in before):
        raise ValueError('Unexpected central Nginx input')
    return before.replace(anchor, NGINX_SNIPPET + anchor, 1)


def caddy(before: str) -> str:
    start = before.index('checkupino.ir {\n')
    end = before.index('\n}', start) + 2
    block = before[start:end]
    old = r'    @panelFile path_regexp panelFile ^/panel/.+\.[^/]+$'
    new = '''    @panelFile {
        path_regexp panelFile ^/panel/.+\\.[^/]+$
        not path /panel/index.html
    }'''
    oldhandler = '''    handle /panel/* {
        header Cache-Control "no-cache"
        try_files {path} /panel/index.html
        file_server
    }'''
    newhandler = '''    handle /panel/* {
        header Cache-Control "private, no-store, max-age=0"
        rewrite * /panel/index.html
        reverse_proxy 127.0.0.1:28080
    }'''
    if (before.count('checkupino.ir {\n') != 1 or block.count(old) != 1
            or block.count(oldhandler) != 1 or 'reverse_proxy 127.0.0.1:28080' not in block):
        raise ValueError('Unexpected central Caddy input')
    return before[:start] + block.replace(old, new).replace(oldhandler, newhandler) + before[end:]


if __name__ == '__main__':
    try:
        if len(sys.argv) != 2 or sys.argv[1] not in ('nginx', 'caddy'):
            raise ValueError('Usage: panel-bootstrap-gateway.py nginx|caddy < prior-config')
        source = sys.stdin.read(262145).replace('\r\n', '\n')
        if len(source) > 262144:
            raise ValueError('Config too large')
        # Match the original qualification's universal-newline read.
        result = {'nginx': nginx, 'caddy': caddy}[sys.argv[1]](source)
        sys.stdout.write(result)
    except ValueError as exc:
        sys.exit(str(exc))
