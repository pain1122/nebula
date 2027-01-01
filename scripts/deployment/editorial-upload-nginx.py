#!/usr/bin/env python3
"""Add the narrow editorial multipart/FPM override to one reviewed Nginx server.
stdin and stdout only; never reads paths, executes commands, or changes a live file.
"""
import sys

def render(config: str) -> str:
    marker = "    location / {\n"
    if (len(config) > 65536 or config.count(marker) != 1
            or config.count("upstream checkupino_php {") != 1
            or "server app:9000;" not in config
            or "root /var/www/public;" not in config
            or "location = /api/admin/article-pdf-uploads" in config
            or "location = /api/admin/articles/write-context" in config):
        raise ValueError("Unexpected gateway config")
    https = "        fastcgi_param HTTPS $preview_https if_not_empty;\n" if "map \"$realip_remote_addr:$http_x_forwarded_proto\" $preview_https {" in config else "        fastcgi_param HTTPS $https if_not_empty;\n"
    def location(uri: str, upload: bool) -> str:
        header = "    location = " + uri + " {\n"
        if upload:
            header += "        client_max_body_size 52M;\n"
        return (header + "        include fastcgi_params;\n" + https
                + "        fastcgi_param SCRIPT_FILENAME $document_root/index.php;\n"
                + "        fastcgi_param SCRIPT_NAME /index.php;\n"
                + '        fastcgi_param PHP_VALUE "upload_max_filesize=50M\\npost_max_size=52M";\n'
                + "        fastcgi_pass checkupino_php;\n"
                + "    }\n\n")
    # A reused FPM worker can retain a FastCGI PHP_VALUE override when a later request
    # omits it. Explicitly restore the measured R2 defaults on every ordinary PHP request.
    ordinary = "    location ~ \\.php$ {\n        include fastcgi_params;\n"
    if config.count(ordinary) != 1 or "fastcgi_param PHP_VALUE" in config:
        raise ValueError("Unexpected ordinary PHP transport configuration")
    config = config.replace(ordinary, ordinary
                            + '        fastcgi_param PHP_VALUE "upload_max_filesize=2M\\npost_max_size=8M";\n', 1)
    return config.replace(marker, location("/api/admin/article-pdf-uploads", True)
                          + location("/api/admin/articles/write-context", False) + marker, 1)

if __name__ == "__main__":
    try:
        data = sys.stdin.read(65537)
        sys.stdout.write(render(data))
    except ValueError as exc:
        sys.exit(str(exc))
