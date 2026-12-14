<?php

namespace App\Http\Controllers\Api;

use App\Services\Health\HealthInput;
use App\Services\Health\PatientHealthService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

class PatientHealthController extends ApiController
{
    public function show(Request $request, PatientHealthService $health)
    {
        return $this->respond($request, fn () => $health->read($request->user()));
    }

    public function update(Request $request, PatientHealthService $health)
    {
        return $this->respond($request, fn () => $health->save($request, $request->user(), $request->all()));
    }

    public function confirmRecommendationAnswers(Request $request, PatientHealthService $health)
    {
        return $this->respond($request, function () use ($request, $health) {
            $data = $request->all();
            HealthInput::keys($data, ['expected_revision', 'catalog_version', 'confirmed']);

            return $health->save($request, $request->user(), $data + [
                'confirm_recommendation_answers' => true, 'changes' => [], 'measurements' => [],
            ]);
        });
    }

    private function respond(Request $request, Closure $operation)
    {
        try {
            abort_unless(config('patient_health.enabled') === true, 503);
            abort_unless(Schema::hasTable('patient_health_snapshots') && Schema::hasTable('patient_biometric_observations'), 503);
            abort_if($request->query->count() !== 0, 422);
            $response = $this->successResponse(data: $operation());
        } catch (ValidationException $exception) {
            $response = $this->errorResponse('Invalid health information.', 422, $exception->errors());
        } catch (HttpExceptionInterface $exception) {
            $response = $this->errorResponse('Health information request could not be completed.', $exception->getStatusCode());
        } catch (Throwable) {
            // Unreadable history/key/schema and failed transactions never expose private values/bindings.
            // No blank fallback, overwrite or automatic retry. Operational telemetry can count status only.
            $response = $this->errorResponse('Health information is temporarily unavailable.', 503);
        }

        return $response->header('Cache-Control', 'private, no-store');
    }
}
