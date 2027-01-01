<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

final class SiteLogo
{
    public const PREFIX = '/api/site-appearance/logo/';

    public function normalize(UploadedFile $file): string
    {
        abort_unless(extension_loaded('gd'), 503, 'Image processing is unavailable.');
        $image = @imagecreatefromstring($file->get());
        if ($image === false) {
            throw ValidationException::withMessages(['logo' => 'The logo could not be decoded.']);
        }

        imagealphablending($image, false);
        imagesavealpha($image, true);
        ob_start();
        try {
            $encoded = imagepng($image);
            $bytes = ob_get_contents();
        } finally {
            ob_end_clean();
        }
        abort_unless($encoded && is_string($bytes) && $bytes !== '', 503, 'The logo could not be processed.');

        return $bytes;
    }

    public function store(string $scope, string $bytes): string
    {
        $digest = hash('sha256', $bytes);
        $disk = Storage::disk('local');
        $path = $this->path($scope, $digest);
        abort_unless($disk->exists($path) || $disk->put($path, $bytes, 'private'), 503, 'The logo could not be saved.');

        return self::PREFIX.$digest;
    }

    public function path(string $scope, string $digest): string
    {
        return 'site-logos/'.hash('sha256', $scope).'/'.$digest.'.png';
    }
}
