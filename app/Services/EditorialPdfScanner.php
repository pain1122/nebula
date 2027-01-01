<?php

namespace App\Services;

use App\Support\EditorialPdfCapacity;

final class EditorialPdfScanner extends ClamdScanner
{
    protected function maxBytes(): int
    {
        return EditorialPdfCapacity::configured();
    }

    protected function socketPath(): mixed
    {
        return EditorialPdfCapacity::socket('scanner');
    }
}