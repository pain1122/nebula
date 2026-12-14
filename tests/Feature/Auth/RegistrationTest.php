<?php

namespace Tests\Feature\Auth;

use App\Enums\UserRole;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RegistrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_registration_screen_can_be_rendered(): void
    {
        $response = $this->get('/register');

        $response->assertStatus(200);
    }

    public function test_new_users_can_register(): void
    {
        $response = $this->post('/register', [
            'name' => 'Test User',
            'email' => 'test@example.com',
            'password' => 'password',
            'password_confirmation' => 'password',
        ]);

        $this->assertAuthenticated();
        $response->assertRedirect(route('dashboard', absolute: false));
    }

    public function test_panel_signup_creates_a_patient_session(): void
    {
        $email = 'panel-signup@example.test';

        $this->withHeader('Origin', 'http://localhost:3000')
            ->postJson('/register', [
                'name' => 'Panel Signup',
                'email' => $email,
                'password' => 'example-password',
                'password_confirmation' => 'example-password',
                'role' => UserRole::RootAdmin->value,
            ])
            ->assertNoContent()
            ->assertHeader('Access-Control-Allow-Origin', 'http://localhost:3000');

        $patient = User::where('email', $email)->sole();
        $this->assertAuthenticatedAs($patient);
        $this->assertSame([UserRole::Patient->value], $patient->getRoleNames()->all());
        $this->getJson('/api/auth/me')->assertJsonPath('data.roles', [UserRole::Patient->value]);
    }

    public function test_panel_signup_returns_duplicate_email_validation(): void
    {
        $user = User::factory()->create();

        $this->postJson('/register', [
            'name' => 'Duplicate Signup',
            'email' => $user->email,
            'password' => 'example-password',
            'password_confirmation' => 'example-password',
        ])->assertUnprocessable()->assertJsonValidationErrors(['email']);

        $this->assertGuest();
    }
}
