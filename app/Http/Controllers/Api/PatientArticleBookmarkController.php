<?php

namespace App\Http\Controllers\Api;

use App\Services\Content\PatientArticleBookmarks;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class PatientArticleBookmarkController extends ApiController
{
    public function index(Request $request, PatientArticleBookmarks $bookmarks)
    {
        return $this->respond($request, $bookmarks);
    }

    public function update(Request $request, PatientArticleBookmarks $bookmarks, string $articleId)
    {
        return $this->respond($request, $bookmarks, $articleId);
    }

    private function respond(Request $request, PatientArticleBookmarks $bookmarks, ?string $id = null)
    {
        try {
            return $this->successResponse(data: $bookmarks->handle($request, $id));
        } catch (HttpExceptionInterface $error) {
            return $this->errorResponse('Saved articles could not be updated.', $error->getStatusCode());
        } catch (Throwable) {
            return $this->errorResponse('Saved articles are temporarily unavailable.', 503);
        }
    }
}
