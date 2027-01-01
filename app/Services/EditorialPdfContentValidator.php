<?php

namespace App\Services;

use App\Support\EditorialPdfCapacity;
use DomainException;

final class EditorialPdfContentValidator extends MedicalContentValidator
{
    public function validate($stream, string $mime): array
    {
        EditorialPdfCapacity::configured();
        if ($mime !== 'application/pdf') {
            throw new DomainException('Editorial PDF intake is unavailable.');
        }

        return parent::validate($stream, $mime);
    }

    protected function purpose(): string
    {
        return 'editorial_pdf';
    }

    protected function capacity(): int
    {
        return EditorialPdfCapacity::configured();
    }

    protected function socket(): mixed
    {
        return EditorialPdfCapacity::socket('parser');
    }
}