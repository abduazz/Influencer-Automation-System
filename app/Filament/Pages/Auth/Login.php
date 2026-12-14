<?php

namespace App\Filament\Pages\Auth;

use App\Models\User;
use DanHarrin\LivewireRateLimiting\Exceptions\TooManyRequestsException;
use Filament\Auth\Http\Responses\Contracts\LoginResponse;
use Filament\Auth\Pages\Login as BaseLogin;
use Filament\Facades\Filament;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class Login extends BaseLogin
{
    public function form(Schema $schema): Schema
    {
        return $schema
            ->components([
                TextInput::make('email')
                    ->label('Email')
                    ->email()
                    ->required()
                    ->autofocus()
                    ->placeholder('your@email.com'),
                TextInput::make('password')
                    ->label('Пароль')
                    ->password()
                    ->required(),
            ]);
    }

    public function authenticate(): ?LoginResponse
    {
        try {
            $this->rateLimit(5);
        } catch (TooManyRequestsException $exception) {
            $this->getRateLimitedNotification($exception)?->send();

            return null;
        }

        $data = $this->form->getState();
        $email = strtolower(trim((string) ($data['email'] ?? '')));
        $password = (string) ($data['password'] ?? '');

        $user = User::query()->whereRaw('LOWER(email) = ?', [$email])->first();

        if (! $user || ! $user->isSuperAdmin() || ! \Illuminate\Support\Facades\Hash::check($password, (string) $user->password)) {
            throw ValidationException::withMessages([
                'data.email' => 'Неверный email или пароль, либо недостаточно прав для входа в панель администратора.',
            ]);
        }

        Auth::guard(Filament::getAuthGuard())->login($user, false);
        session()->regenerate();

        return app(LoginResponse::class);
    }
}
