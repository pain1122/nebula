<?php

namespace Tests\Support;

use App\Models\Questionnaire;
use App\Models\User;
use App\Services\Intake\IntakeDefinition;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

final class ErfanIntakeSeeder extends Seeder
{
    public const PATIENT_EMAIL = 'erfan-intake-patient@example.test';

    public const OPERATOR_EMAIL = 'erfan-intake-operator@example.test';

    public const PASSWORD = 'synthetic-intake-test';

    public function run(): void
    {
        if (! app()->environment('testing') || DB::connection()->getDriverName() !== 'sqlite'
            || DB::connection()->getDatabaseName() !== ':memory:') {
            throw new RuntimeException('Erfan fixtures require an isolated in-memory test database.');
        }

        $template = IntakeDefinition::erfanTemplate();
        IntakeDefinition::validate($template['intake_definition']);
        Questionnaire::create($template + ['status' => 'published', 'published_at' => now()]);

        $password = Hash::make(self::PASSWORD);
        User::factory()->patient()->create([
            'name' => 'Synthetic Erfan Patient',
            'first_name' => 'Synthetic',
            'last_name' => 'Erfan Patient',
            'birth_date' => '1990-11-06',
            'phone' => '09000000146',
            'email' => self::PATIENT_EMAIL,
            'password' => $password,
        ]);
        User::factory()->admin()->create(['email' => self::OPERATOR_EMAIL, 'password' => $password]);
    }
}
