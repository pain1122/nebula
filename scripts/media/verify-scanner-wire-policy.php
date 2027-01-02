<?php

declare(strict_types=1);

/** Linux-only, isolated synthetic Unix listener; exercises actual PHP ClamdScanner, never live clamd. */
$root = dirname(__DIR__, 2);
foreach ([
    'app/Enums/ReservationFileScanStatus.php',
    'app/Support/MedicalScanVerdict.php',
    'app/Support/MedicalScannerPolicy.php',
    'app/Support/FileUploadPolicy.php',
    'app/Services/ClamdScanner.php',
] as $file) {
    require_once $root.'/'.$file;
}

use App\Enums\ReservationFileScanStatus;
use App\Services\ClamdScanner;

if (! function_exists('pcntl_fork') || ! in_array('unix', stream_get_transports(), true)) {
    fwrite(STDERR, "Linux Unix-socket and pcntl runtime required; no test performed.\n");
    exit(2);
}
$socket = '';
function config(string $key, mixed $default = null): mixed
{
    global $socket;

    return match ($key) {
        'medical.scanner.socket' => $socket,
        'medical.scanner.timeout_seconds' => 5,
        'uploads.scanner_max_bytes', 'uploads.capacity_max_bytes' => 10485760,
        default => $default,
    };
}
function exactRead($client, int $length): string
{
    $buffer = '';
    while (strlen($buffer) < $length) {
        $chunk = fread($client, $length - strlen($buffer));
        if ($chunk === false || $chunk === '') {
            throw new RuntimeException('Wire fixture incomplete');
        }
        $buffer .= $chunk;
    }

    return $buffer;
}
function serveFixture($server, array $commands, array $replies, string $body): void
{
    foreach ($commands as $index => $expected) {
        $client = stream_socket_accept($server, 4);
        if (! is_resource($client)) {
            throw new RuntimeException('Wire fixture connection missing');
        }
        stream_set_timeout($client, 4);
        try {
            $command = '';
            while (! str_ends_with($command, "\0") && strlen($command) < 32) {
                $command .= exactRead($client, 1);
            }
            if ($command !== $expected) {
                throw new RuntimeException('Wire fixture command mismatch');
            }
            if ($command === "zINSTREAM\0") {
                $received = '';
                while (true) {
                    $length = unpack('N', exactRead($client, 4))[1];
                    if ($length === 0) {
                        break;
                    }
                    if ($length > 65536 || strlen($received) + $length > strlen($body)) {
                        throw new RuntimeException('Wire fixture stream exceeds expected length');
                    }
                    $received .= exactRead($client, $length);
                }
                if ($received !== $body) {
                    throw new RuntimeException('Wire fixture stream mismatch');
                }
            }
            if (fwrite($client, $replies[$index]."\0") === false) {
                throw new RuntimeException('Wire fixture response failed');
            }
        } finally {
            fclose($client);
        }
    }
}
function proof(string $label, array $commands, array $replies, ?ReservationFileScanStatus $expected): void
{
    global $socket;
    $directory = sys_get_temp_dir().'/checkupino-policy-'.bin2hex(random_bytes(8));
    if (! mkdir($directory, 0700)) {
        throw new RuntimeException('Cannot create isolated socket directory');
    }
    $socket = $directory.'/scan.sock';
    $server = stream_socket_server('unix://'.$socket, $errno, $error);
    if (! is_resource($server)) {
        rmdir($directory);
        throw new RuntimeException('Cannot create isolated socket');
    }
    $body = str_repeat('synthetic scanner body ', 5000);
    $pid = pcntl_fork();
    if ($pid === -1) {
        fclose($server);
        unlink($socket);
        rmdir($directory);
        throw new RuntimeException('Cannot fork fixture');
    }
    if ($pid === 0) {
        try {
            serveFixture($server, $commands, $replies, $body);
            fclose($server);
            exit(0);
        } catch (Throwable $failure) {
            fwrite(STDERR, 'Fixture failed: '.$failure->getMessage()."\n");
            exit(1);
        }
    }
    fclose($server);
    $stream = fopen('php://temp', 'w+b');
    fwrite($stream, $body);
    rewind($stream);
    try {
        try {
            $result = (new ClamdScanner)->scan($stream);
            if ($expected === null || $result->status !== $expected || $result->engineVersion !== '1.5.5'
                || $result->databaseVersion !== '28229' || $result->checksumSha256 !== hash('sha256', $body)) {
                throw new LogicException('Unexpected scanner result: '.$label);
            }
        } catch (RuntimeException $failure) {
            if ($expected !== null || $failure->getMessage() !== 'Medical scanner is unavailable or rejected the scan.') {
                throw $failure;
            }
        }
    } finally {
        fclose($stream);
        pcntl_waitpid($pid, $childStatus);
        unlink($socket);
        rmdir($directory);
    }
    if (! pcntl_wifexited($childStatus) || pcntl_wexitstatus($childStatus) !== 0) {
        throw new RuntimeException('Fixture child did not finish cleanly: '.$label);
    }
    echo "PASS $label\n";
}

$now = time();
$current = 'ClamAV 1.5.5/28229/'.gmdate('D M j H:i:s Y', $now);
$commands = ["zVERSION\0", "zINSTREAM\0", "zVERSION\0"];
proof('patched clean and exact streamed checksum', $commands, [$current, 'stream: OK', $current], ReservationFileScanStatus::Clean);
proof('patched infected verdict', $commands, [$current, 'stream: Eicar-Test-Signature FOUND', $current], ReservationFileScanStatus::Infected);
proof('patched encrypted verdict fails', $commands, [$current, 'stream: Heuristics.Encrypted.PDF FOUND', $current], ReservationFileScanStatus::Failed);
proof('old engine rejected before stream', ["zVERSION\0"], [str_replace('1.5.5','1.5.4',$current)], null);
proof('stale database rejected before stream', ["zVERSION\0"], ['ClamAV 1.5.5/28224/'.gmdate('D M j H:i:s Y', $now-172801)], null);
proof('reload during scan rejects clean answer', $commands, [$current, 'stream: OK', str_replace('/28229/','/28230/',$current)], null);
proof('invalid timestamp rejected before stream', ["zVERSION\0"], ['ClamAV 1.5.5/28229/now'], null);
echo "CHECKUPINO_WIRE_POLICY_PASS checks=7\n";
