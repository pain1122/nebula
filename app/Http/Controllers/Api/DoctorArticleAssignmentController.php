<?php

namespace App\Http\Controllers\Api;

use App\Services\Content\PatientArticleAssignments;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class DoctorArticleAssignmentController extends ApiController
{
    public function index(Request $request, PatientArticleAssignments $assignments, string $reservationId): JsonResponse
    {
        return $this->respond($request, $assignments, $reservationId);
    }

    public function update(Request $request, PatientArticleAssignments $assignments, string $reservationId, string $articleId): JsonResponse
    {
        return $this->respond($request, $assignments, $reservationId, $articleId);
    }

    private function respond(Request $request, PatientArticleAssignments $assignments, string $reservationId, ?string $articleId = null): JsonResponse
    {
        try {
            $result = $assignments->handle($request, $reservationId, $articleId);

            return $this->successResponse(data: $result['data'], meta: $result['meta'] ?? []);
        } catch (ValidationException) {
            return $this->errorResponse('Invalid article assignment query.', 422);
        } catch (HttpExceptionInterface $error) {
            return $this->errorResponse('Article assignments could not be accessed or changed.', $error->getStatusCode());
        } catch (Throwable) {
            return $this->errorResponse('Article assignments are temporarily unavailable.', 503);
        }
    }
}
