<?php

namespace App\Support;

use Hackzilla\PasswordGenerator\Generator\PronounceablePasswordGenerator;

final class PatientPassword
{
    public function generate(): string
    {
        $library = resource_path('vendor/hackzilla-password-generator');
        $prefix = 'Hackzilla\\PasswordGenerator\\';
        $load = static function (string $class) use ($library, $prefix): void {
            if (! str_starts_with($class, $prefix)) {
                return;
            }
            $relative = substr($class, strlen($prefix));
            $file = $library.'/'.str_replace('\\', '/', $relative).'.php';
            if (is_file($file)) {
                require $file;
            }
        };

        spl_autoload_register($load);
        try {
            $generator = new PronounceablePasswordGenerator;
            $generator->setUppercase(false)->setLowercase(true)->setNumbers(false)->setSymbols(false)->setLength(6);

            return implode('-', [
                $generator->generatePassword(),
                $generator->generatePassword(),
                $generator->generatePassword(),
                (string) $generator->randomInteger(1000, 9999),
            ]);
        } finally {
            spl_autoload_unregister($load);
        }
    }
}
