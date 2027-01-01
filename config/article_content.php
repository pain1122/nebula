<?php

return [
    'enabled' => env('ARTICLE_ADMIN_ENABLED', false),
    // Only an independently provisioned hospital may enable shared catalog reads.
    'shared_catalog_enabled' => env('ARTICLE_SHARED_CATALOG_ENABLED', false),
    'content_owner' => env('CHECKUPINO_CONTENT_OWNER'),
    'shared_media_owner_enabled' => env('ARTICLE_SHARED_MEDIA_OWNER_ENABLED', false),
    'shared_media_owner_url' => env('ARTICLE_SHARED_MEDIA_OWNER_URL'),
    'shared_media_token' => env('ARTICLE_SHARED_MEDIA_TOKEN'),
    // Coordinated release gate; never enable before the exact index and matching panel qualify.
    'audience_enabled' => env('ARTICLE_AUDIENCE_ENABLED', false),
    // Coordinated language-presence delivery; historical audience flags remain immutable.
    'translation_presence_enabled' => env('ARTICLE_TRANSLATION_PRESENCE_ENABLED', false),
    'localized_labels_enabled' => env('ARTICLE_LOCALIZED_LABELS_ENABLED', false),
    'presentation_enabled' => env('ARTICLE_PRESENTATION_ENABLED', false),
    'scheduling_enabled' => env('ARTICLE_SCHEDULING_ENABLED', false),
    'publisher_enabled' => env('ARTICLE_PUBLISHER_ENABLED', false),
    'media_enabled' => env('ARTICLE_MEDIA_ENABLED', false),
    'sapiba_local_thumbnails_enabled' => env('ARTICLE_SAPIBA_LOCAL_THUMBNAILS_ENABLED', false),
    'import_pilot_package_sha256' => env('ARTICLE_IMPORT_PILOT_PACKAGE_SHA256'),
];
