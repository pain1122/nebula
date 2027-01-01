<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Services\Content\ArticlePdfUploads;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class ArticlePdfUploadController extends ApiController
{
    public function preview(Request $request, ArticlePdfUploads $uploads, string $articleId, string $uploadId)
    {
        try {
            $file = $uploads->preview($request, $articleId, $uploadId);
            return response()->stream(function () use ($file) {
                try { fpassthru($file['stream']); }
                finally { fclose($file['stream']); }
            }, 200, [
                'Content-Type' => 'application/pdf', 'Content-Length' => (string) $file['bytes'],
                'Content-Disposition' => 'inline', 'Cache-Control' => 'private, no-store',
                'X-Content-Type-Options' => 'nosniff', 'Content-Security-Policy' => "default-src 'none'; sandbox",
                'Referrer-Policy' => 'no-referrer', 'X-Frame-Options' => 'SAMEORIGIN',
            ]);
        } catch (ValidationException) {
            return $this->errorResponse('Invalid PDF preview request.', 422);
        } catch (HttpExceptionInterface $error) {
            return $this->errorResponse('PDF preview could not be completed.', $error->getStatusCode());
        } catch (Throwable) {
            return $this->errorResponse('PDF preview is temporarily unavailable.', 503);
        }
    }

    public function store(Request $request, ArticlePdfUploads $uploads)
    {
        try {
            return $this->successResponse(data: $uploads->stage($request), status: 201);
        } catch (ValidationException) {
            return $this->errorResponse('Invalid PDF attachment.', 422);
        } catch (HttpExceptionInterface $error) {
            return $this->errorResponse('PDF attachment could not be saved.', $error->getStatusCode());
        } catch (Throwable) {
            return $this->errorResponse('PDF attachment is temporarily unavailable.', 503);
        }
    }
}
