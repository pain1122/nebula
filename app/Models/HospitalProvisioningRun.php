<?php
namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

final class HospitalProvisioningRun extends Model
{
    use HasUlids;
    public function uniqueIds(): array { return ['public_id']; }
    protected $fillable = ['actor_id','domain','idempotency_key','fingerprint','status','appearance','hospital_details','stages','events','fail_stage','available_at','mode','claim_hash','lease_until','local_url','tenant_instance_id','execution_plan','execution_plan_sha256'];
    protected $hidden = ['actor_id','idempotency_key','fingerprint','fail_stage','claim_hash','lease_until','execution_plan'];
    protected function casts(): array {
        return ['appearance'=>'array','hospital_details'=>'array','stages'=>'array','events'=>'array','execution_plan'=>'array','available_at'=>'datetime','lease_until'=>'datetime'];
    }
}
