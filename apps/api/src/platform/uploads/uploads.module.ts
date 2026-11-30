import { Module } from '@nestjs/common';
import { ClamAvService } from './clamav.service';
import { UploadValidationService } from './upload-validation.service';

/** Import this module from any future presign/upload feature module. */
@Module({
  providers: [UploadValidationService, ClamAvService],
  exports: [UploadValidationService, ClamAvService],
})
export class UploadsModule {}
