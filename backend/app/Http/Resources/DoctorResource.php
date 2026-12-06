<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DoctorResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'user_id' => $this->user_id,
            'full_name' => $this->full_name,
            'specialization' => $this->specialization,
            'sip_number' => $this->sip_number,
            'is_active' => $this->is_active,
            'schedules' => $this->whenLoaded(
                'schedules',
                fn () => DoctorScheduleResource::collection($this->schedules),
            ),
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
        ];
    }
}
