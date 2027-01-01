<?php

namespace App\Services\Auth;

use DOMDocument;
use DOMXPath;
use Illuminate\Support\Facades\Http;
use RuntimeException;

final class FaraPayamakOtpSender implements SmsOtpSender
{
    private const ENDPOINT = 'https://api.payamak-panel.com/post/send.asmx';
    private const SERVICE = 'http://tempuri.org/';
    private const SOAP = 'http://schemas.xmlsoap.org/soap/envelope/';

    public function __construct(
        private readonly string $username,
        private readonly string $apiKey,
        private readonly int $bodyId,
    ) {
        if (trim($username) === '' || trim($apiKey) === '' || $bodyId <= 0 || $bodyId > 2147483647) {
            throw new RuntimeException('SMS service is not configured.');
        }
    }

    /** Draft assumes the approved service template accepts exactly one OTP variable. */
    public function send(string $mobile, string $otp): string
    {
        if (! preg_match('/\A09[0-9]{9}\z/', $mobile) || ! preg_match('/\A[0-9]{6}\z/', $otp)) {
            throw new RuntimeException('Invalid SMS request.');
        }

        try {
            $xml = new DOMDocument('1.0', 'UTF-8');
            $envelope = $xml->appendChild($xml->createElementNS(self::SOAP, 'soap:Envelope'));
            $body = $envelope->appendChild($xml->createElementNS(self::SOAP, 'soap:Body'));
            $method = $body->appendChild($xml->createElementNS(self::SERVICE, 'tem:SendByBaseNumber2'));
            foreach (['username' => $this->username, 'password' => $this->apiKey,
                'text' => $otp, 'to' => $mobile, 'bodyId' => (string) $this->bodyId] as $key => $value) {
                $node = $method->appendChild($xml->createElementNS(self::SERVICE, 'tem:'.$key));
                $node->appendChild($xml->createTextNode($value));
            }
            $payload = $xml->saveXML();
            if (! is_string($payload)) {
                throw new RuntimeException('Invalid SMS request.');
            }
            $response = Http::withBody($payload, 'text/xml; charset=utf-8')
                ->withHeaders(['SOAPAction' => '"'.self::SERVICE.'SendByBaseNumber2"'])
                ->withoutRedirecting()->connectTimeout(5)->timeout(10)
                ->post(self::ENDPOINT);
            $raw = $response->body();
            if ($response->status() !== 200 || strlen($raw) > 10240 || str_contains($raw, "\0")
                || stripos($raw, '<!DOCTYPE') !== false || ! preg_match('//u', $raw)) {
                throw new RuntimeException('Invalid SMS response.');
            }
            $doc = new DOMDocument();
            if (! $doc->loadXML($raw, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING) || $doc->doctype !== null) {
                throw new RuntimeException('Invalid SMS response.');
            }
            $xpath = new DOMXPath($doc);
            $xpath->registerNamespace('soap', self::SOAP);
            $xpath->registerNamespace('tem', self::SERVICE);
            if ($xpath->query('/soap:Envelope/soap:Body')->length !== 1
                || $xpath->query('/soap:Envelope/soap:Body/*')->length !== 1) {
                throw new RuntimeException('Invalid SMS response.');
            }
            $nodes = $xpath->query('/soap:Envelope/soap:Body/tem:SendByBaseNumber2Response/tem:SendByBaseNumber2Result');
            if ($nodes === false || $nodes->length !== 1 || $nodes->item(0)->childElementCount !== 0) {
                throw new RuntimeException('Invalid SMS response.');
            }
            $receipt = trim($nodes->item(0)->textContent);
            // Same-platform docs: success is a receipt of more than 15 digits; verify with Fara before enabling.
            if (! preg_match('/\A[1-9][0-9]{15,31}\z/', $receipt)) {
                throw new RuntimeException('SMS not accepted.');
            }
            return $receipt;
        } catch (\Throwable) {
            // Do not leak credentials, request bodies, phone numbers, OTPs, raw errors or responses.
            throw new RuntimeException('SMS service unavailable.');
        }
    }
}
