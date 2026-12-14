<?php

return [
    'enabled' => env('ARTICLE_ADMIN_ENABLED', false),
    'presentation_enabled' => env('ARTICLE_PRESENTATION_ENABLED', false),
    'scheduling_enabled' => env('ARTICLE_SCHEDULING_ENABLED', false),
    'publisher_enabled' => env('ARTICLE_PUBLISHER_ENABLED', false),
    'media_enabled' => env('ARTICLE_MEDIA_ENABLED', false),
    'sapiba_local_thumbnails_enabled' => env('ARTICLE_SAPIBA_LOCAL_THUMBNAILS_ENABLED', false),
    'import_pilot_package_sha256' => env('ARTICLE_IMPORT_PILOT_PACKAGE_SHA256'),
];
