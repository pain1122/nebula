<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Services\Content\PatientArticleAssignments;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class PatientArticleAssignmentController extends ApiController
{
    public function __invoke(Request $request, PatientArticleAssignments $assignments, ?string $patientId = null, ?string $articleId = null): JsonResponse
    {
        try {
            $result = $assignments->forStaff($request, $patientId, $articleId);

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
