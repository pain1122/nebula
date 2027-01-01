<?php

return [
    // Temporary corpus intake capacity; ordinary medical limits remain unchanged.
    // Release remains disabled until dedicated parser/scanner and publication gates pass.
    'enabled' => env('EDITORIAL_PDF_ENABLED', false),
    // Unscanned native drafts may be inspected only by explicitly enabled local editorial installations.
    'local_preview_enabled' => env('EDITORIAL_PDF_LOCAL_PREVIEW_ENABLED', false),
    'max_bytes' => env('EDITORIAL_PDF_MAX_BYTES', 50 * 1024 * 1024),
    'parser_socket' => '/run/editorial-pdf-content/content.sock',
    'scanner_socket' => '/run/editorial-pdf-scan/clamd.sock',
];