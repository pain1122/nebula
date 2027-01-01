<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Services\Content\ArticleDraftWrite;
use App\Services\Content\Import\SapibaArticlePresentation;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class ArticleDraftWriteController extends ApiController
{
    public function context(Request $request, ArticleDraftWrite $writer, ?string $articleId = null)
    {
        return $this->respond($request, $writer, 'context', $articleId);
    }

    public function store(Request $request, ArticleDraftWrite $writer)
    {
        return $this->respond($request, $writer, 'save');
    }

    public function update(Request $request, ArticleDraftWrite $writer, string $articleId)
    {
        return $this->respond($request, $writer, 'save', $articleId);
    }

    private function respond(Request $request, ArticleDraftWrite $writer, string $operation, ?string $id = null)
    {
        try {
            abort_unless(config('article_content.enabled') === true, 503);
            foreach (['article_catalog_state', 'article_terms', 'article_term_versions', 'articles', 'article_versions', 'article_version_terms'] as $table) {
                abort_unless(Schema::hasTable($table), 503);
            }
            $result = $operation === 'context' ? $writer->context($request, $id) : $writer->save($request, $id);
            if ($operation === 'context' && $result['current'] !== null) {
                $result['current'] = app(SapibaArticlePresentation::class)->withSourcePresentation($result['current']);
                $result['patient_article_ref'] = app(\App\Services\Content\ArticleSourceIdentity::class)->encode('local', strtolower($id));
            }

            $created = $operation === 'save' && $id === null && ($result['import']['replayed'] ?? false) !== true;

            return $this->successResponse(data: $result, status: $created ? 201 : 200);
        } catch (ValidationException) {
            return $this->errorResponse('Invalid article draft input.', 422);
        } catch (HttpExceptionInterface $error) {
            return $this->errorResponse('Article draft request could not be completed.', $error->getStatusCode());
        } catch (QueryException $error) {
            $conflict = in_array((string) $error->getCode(), ['23000', '23505', '40001'], true);

            return $this->errorResponse('Article draft request could not be completed.', $conflict ? 409 : 503);
        } catch (Throwable) {
            return $this->errorResponse('Article drafts are temporarily unavailable.', 503);
        }
    }
}
