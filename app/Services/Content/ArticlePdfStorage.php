<?php

namespace App\Services\Content;

use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class ArticlePdfStorage
{
    public function disk(): \Illuminate\Contracts\Filesystem\Filesystem
    {
        $config=config('filesystems.disks.article-pdfs');
        if (!is_array($config) || ($config['driver']??null)!=='local'
            || ($config['root']??null)!==storage_path('app/article-pdfs')
            || ($config['visibility']??null)!=='private' || ($config['serve']??null)!==false) {
            throw new RuntimeException('Editorial PDF storage is unavailable.');
        }
        return Storage::disk('article-pdfs');
    }

    public function key(string $id,string $checksum): string
    {
        if (!preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$id)
            || !preg_match('/^[a-f0-9]{64}$/D',$checksum)) {
            throw new RuntimeException('Editorial PDF identity is invalid.');
        }
        return 'published/'.$id.'/'.$checksum.'.pdf';
    }

    /** Build the private authored key from validated identity; verify a complete temporary snapshot before exposing it. */
    public function copyStaged(object $upload): mixed
    {
        $in = null; $out = null;
        try {
            $id = $upload->public_id;
            $checksum = $upload->checksum_sha256;
            $bytes = (int) $upload->size_bytes;
            if (!is_string($id) || !preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D', $id)
                || !is_string($checksum) || !preg_match('/^[a-f0-9]{64}$/D', $checksum)
                || $bytes < 5 || $bytes > \App\Support\MedicalContentProtocol::EDITORIAL_PDF_MAX_BYTES) throw new RuntimeException;
            $key = 'quarantine/authored/'.$id.'/'.$checksum.'.pdf';
            if ($upload->object_key !== $key) throw new RuntimeException;
            $in = $this->disk()->readStream($key);
            $out = tmpfile();
            if (!is_resource($in) || !is_resource($out)
                || stream_copy_to_stream($in, $out, $bytes + 1) !== $bytes
                || fread($in, 1) !== '' || !feof($in)) throw new RuntimeException;
            rewind($out);
            $hash = hash_init('sha256'); hash_update_stream($hash, $out);
            if (!hash_equals($checksum, hash_final($hash))) throw new RuntimeException;
            rewind($out);
            $header = fread($out, 65536);
            if (!str_starts_with($header, '%PDF-') || (new \finfo(FILEINFO_MIME_TYPE))->buffer($header) !== 'application/pdf') throw new RuntimeException;
            rewind($out);
            return $out;
        } catch (\Throwable) {
            if (is_resource($out)) fclose($out);
            throw new RuntimeException('Private PDF draft integrity is unavailable.');
        } finally {
            if (is_resource($in)) fclose($in);
        }
    }

    public function copy(object $asset): mixed
    {
        $in=null;$out=null;
        try {
            if ($asset->purpose!=='article_pdf' || $asset->disk!=='article-pdfs' || $asset->mime_type!=='application/pdf'
                || (int)$asset->size_bytes<1 || (int)$asset->size_bytes>\App\Support\MedicalContentProtocol::EDITORIAL_PDF_MAX_BYTES
                || $asset->object_key!==$this->key($asset->public_id,$asset->checksum_sha256)) throw new RuntimeException;
            $in=$this->disk()->readStream($asset->object_key);
            $out=tmpfile();
            if (!is_resource($in)||!is_resource($out)
                || stream_copy_to_stream($in,$out,(int)$asset->size_bytes+1)!==(int)$asset->size_bytes
                || fread($in,1)!==''||!feof($in)) throw new RuntimeException;
            rewind($out);
            $hash=hash_init('sha256');hash_update_stream($hash,$out);
            if (!hash_equals($asset->checksum_sha256,hash_final($hash))) throw new RuntimeException;
            rewind($out);
            if ((new \finfo(FILEINFO_MIME_TYPE))->buffer(fread($out,65536))!=='application/pdf') throw new RuntimeException;
            rewind($out);
            return $out;
        } catch (\Throwable) {
            if (is_resource($out)) fclose($out);
            throw new RuntimeException('Editorial PDF integrity is unavailable.');
        } finally {
            if (is_resource($in)) fclose($in);
        }
    }
}