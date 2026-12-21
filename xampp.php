<?php
declare(strict_types=1);

const MAX_REQUEST_SIZE = 5 * 1024 * 1024 + 32 * 1024;

function sendError(int $status, string $message): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['error' => $message], JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

$requestPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
$authority = $_SERVER['HTTP_HOST'] ?? '';
if (!is_string($requestPath)
    || !preg_match('~^(/[a-zA-Z0-9_/-]*?)(/api/[A-Za-z0-9/-]+)$~D', $requestPath, $route)
    || !preg_match('~^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$~iD', $authority)) {
    sendError(404, 'Page not found.');
}
$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET', 'POST', 'PATCH'], true)) {
    sendError(405, 'Method not allowed.');
}
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > MAX_REQUEST_SIZE) {
    sendError(413, 'The request is too large.');
}
$body = file_get_contents('php://input', false, null, 0, MAX_REQUEST_SIZE + 1);
if ($body === false || strlen($body) > MAX_REQUEST_SIZE) {
    sendError(413, 'The request is too large.');
}

$headers = [];
foreach ([
    'CONTENT_TYPE' => 'content-type',
    'HTTP_COOKIE' => 'cookie',
    'HTTP_ORIGIN' => 'origin',
    'HTTP_SEC_FETCH_SITE' => 'sec-fetch-site',
    'HTTP_X_CAMPUSFIX_USER' => 'x-campusfix-user',
] as $serverKey => $headerName) {
    if (isset($_SERVER[$serverKey])) {
        $headers[$headerName] = $_SERVER[$serverKey];
    }
}
$headers['content-length'] = (string) strlen($body);
$scheme = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https' : 'http';
$metadata = json_encode([
    'url' => $scheme . '://' . $authority . $route[2],
    'method' => $method,
    'headers' => $headers,
], JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);

$logFolder = __DIR__ . '/.data';
if (!is_dir($logFolder) && !@mkdir($logFolder) && !is_dir($logFolder)) {
    sendError(503, 'CampusFix cannot write to its local data folder.');
}
$installedNode = (getenv('ProgramFiles') ?: 'C:/Program Files') . '/nodejs/node.exe';
$node = is_file($installedNode) ? $installedNode : 'node.exe';
$command = [$node];
if (is_file(__DIR__ . '/.env')) {
    $command[] = '--env-file=.env';
}
$command[] = 'server/xampp.mjs';
$process = @proc_open(
    $command,
    [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', $logFolder . '/xampp.log', 'a']],
    $pipes,
    __DIR__,
    null,
    ['bypass_shell' => true, 'binary_pipes' => true]
);
if (!is_resource($process)) {
    sendError(503, 'CampusFix needs Node.js 22.13 or newer. Install Node.js and restart Apache.');
}

$payload = $metadata . "\n" . $body;
$written = 0;
while ($written < strlen($payload)) {
    $bytes = @fwrite($pipes[0], substr($payload, $written, 65536));
    if (!$bytes) {
        break;
    }
    $written += $bytes;
}
fclose($pipes[0]);
$line = fgets($pipes[1], 16384);
$result = $line === false ? null : json_decode($line, true);
if (!isset($result['status'], $result['headers'])) {
    fclose($pipes[1]);
    proc_close($process);
    sendError(503, 'CampusFix could not start. Check .data/xampp.log for details.');
}

http_response_code($result['status']);
foreach (['content-type', 'content-disposition', 'cache-control', 'set-cookie'] as $name) {
    if (!isset($result['headers'][$name])) {
        continue;
    }
    $value = $result['headers'][$name];
    if ($name === 'set-cookie') {
        $value = str_replace('; Path=/;', '; Path=' . $route[1] . '/;', $value);
    }
    header($name . ': ' . $value);
}
fpassthru($pipes[1]);
fclose($pipes[1]);
proc_close($process);
