<?php

namespace App\Services\Content;

use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/** Explicit read-only connection; never changes the application's default database. */
final class SharedCatalogConnection
{
    public function __construct(private readonly ArticleSourceIdentity $identity) {}

    public function read(callable $operation): mixed
    {
        if (!$this->identity->enabled()) throw new RuntimeException('Shared catalog is disabled.');
        $this->identity->prefix(); // Require a provisioned immutable owner.
        $config = config('database.connections.shared_catalog');
        foreach (['host', 'database', 'username', 'password'] as $field) {
            if (!is_string($config[$field] ?? null) || trim($config[$field]) === '') {
                throw new RuntimeException('Shared catalog configuration is incomplete.');
            }
        }
        $local = DB::connection();
        if (($config['database'] ?? null) === $local->getDatabaseName()
            || in_array(strtolower($config['username']), ['root', 'admin', 'mysql'], true)
            || ($config['driver'] ?? null) !== 'mysql') {
            throw new RuntimeException('Shared catalog owner boundary is invalid.');
        }
        $connection = DB::connection('shared_catalog');
        if ($connection->transactionLevel() !== 0) throw new RuntimeException('Shared catalog transaction already active.');
        $connection->statement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        return $connection->transaction(function () use ($connection, $operation) {
            $receipt = $connection->table('catalog_readiness')->first(['ready']);
            if ($receipt === null || (int)$receipt->ready !== 1) throw new RuntimeException('Shared catalog not ready.');
            return $operation($connection);
        });
    }
}