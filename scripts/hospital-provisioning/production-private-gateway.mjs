// Pure owner-specific private gateway configuration. No host execution.
// The validated deterministic plan is the sole source of the server name.
// Shared/public publication, PDF transport, SMS and arbitrary storage serving
// are intentionally not admitted by this private qualification template.
import {createHash} from 'node:crypto';
import {describeLayout,planDigest} from './production-resource-layout.mjs';
const required=v=>{if(!v)throw Error('Owner gateway refused');};
const digest=b=>createHash('sha256').update(b).digest('hex');

export function renderPrivateGateway(plan,port){
  const layout=describeLayout(plan,port),domain=plan.domain;
  required(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain));
  const fastcgi=String.raw`        fastcgi_param QUERY_STRING $query_string;
        fastcgi_param REQUEST_METHOD $request_method;
        fastcgi_param CONTENT_TYPE $content_type;
        fastcgi_param CONTENT_LENGTH $content_length;
        fastcgi_param REQUEST_URI $request_uri;
        fastcgi_param DOCUMENT_URI $document_uri;
        fastcgi_param SCRIPT_FILENAME /var/www/public/index.php;
        fastcgi_param SCRIPT_NAME /index.php;
        fastcgi_param DOCUMENT_ROOT /var/www/public;
        fastcgi_param SERVER_PROTOCOL $server_protocol;
        fastcgi_param REQUEST_SCHEME https;
        fastcgi_param HTTPS on;
        fastcgi_param SERVER_NAME $host;
        fastcgi_param SERVER_PORT 443;
        fastcgi_param REMOTE_ADDR $remote_addr;
        fastcgi_param REDIRECT_STATUS 200;
        fastcgi_param PHP_VALUE "upload_max_filesize=2M\npost_max_size=8M";
        fastcgi_pass checkupino_owner_php;`;
  const security=`        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;`;
  const apiLocation=(match)=>`    location ${match} {
${fastcgi}
    }`;
  const staticLocation=(match,immutable=false)=>`    location ${match} {
        try_files $uri =404;
        disable_symlinks on from=/var/www/panel;
        add_header Cache-Control "${immutable?'private, max-age=31536000, immutable':'private, no-cache'}" always;
${security}
    }`;
  const template=`# Private hospital gateway. Loopback publication is defined separately by the exact layout.
upstream checkupino_owner_php { server app:9000; }

server {
    listen 80 default_server;
    server_name _;
    return 404;
}
server {
    listen 80;
    server_name ${domain};
    root /var/www;
    charset utf-8;
    client_max_body_size 8M;
    autoindex off;
    absolute_redirect off;
${security}

    location = / { return 302 /panel/; }
    location = /panel { return 302 /panel/; }

    location = /panel/index.html {
        ssi on;
        ssi_silent_errors on;
        disable_symlinks on from=/var/www/panel;
        add_header Cache-Control "private, no-store, max-age=0" always;
${security}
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
        fastcgi_param SCRIPT_FILENAME /var/www/public/index.php;
        fastcgi_param DOCUMENT_ROOT /var/www/public;
        fastcgi_param SERVER_PROTOCOL $server_protocol;
        fastcgi_param REQUEST_SCHEME https;
        fastcgi_param HTTPS on;
        fastcgi_param HTTP_HOST $host;
        fastcgi_param SERVER_NAME $host;
        fastcgi_param SERVER_PORT 443;
        fastcgi_param REMOTE_ADDR $remote_addr;
        fastcgi_param REDIRECT_STATUS 200;
        fastcgi_param PHP_VALUE "upload_max_filesize=2M\\npost_max_size=8M";
        fastcgi_pass checkupino_owner_php;
    }
${staticLocation('^~ /panel/assets/',true)}
${staticLocation('^~ /panel/third-party-notices/')}
${staticLocation('^~ /panel/pdfjs-assets/')}
${['manifest.json','robots.txt','THIRD_PARTY_NOTICES.txt','favicon.ico','logo192.png','logo512.png'].map(name=>staticLocation('= /panel/'+name)).join('\n')}
    location /panel/ { rewrite ^ /panel/index.html last; }
${['= /api','^~ /api/','= /sanctum/csrf-cookie','= /up','= /login','= /logout','= /register'].map(apiLocation).join('\n')}
    # No raw application files, storage, PHP paths, or unreviewed public endpoints.
    location / { return 404; }
}
`;
  return {phase:'private-gateway-rendered-only',run_id:layout.run_id,tenant_id:layout.tenant_id,namespace:layout.namespace,
    plan_sha256:layout.plan_sha256,layout_sha256:planDigest(layout),port,filename:'gateway.conf',
    file_sha256:digest(template),contents:Buffer.from(template,'utf8')};
}
