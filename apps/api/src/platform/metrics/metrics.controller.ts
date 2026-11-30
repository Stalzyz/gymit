import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces } from '@nestjs/swagger';
import { Public } from '../access-control/access-control.decorators';
import { RawResponse } from '../http/raw-response.decorator';
import { METRICS_CONTENT_TYPE, MetricsService } from './metrics.service';

/**
 * Unversioned by design: Prometheus and uptime monitors scrape the same
 * public path as /health. @Public bypasses auth, CSRF and tenant guards;
 * @RawResponse prevents the standard { data, meta } envelope from corrupting
 * the text exposition format.
 */
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  @Public()
  @RawResponse()
  @Header('Content-Type', METRICS_CONTENT_TYPE)
  @ApiOperation({
    summary: 'Prometheus metrics',
    description:
      'Public aggregate-only counters and gauges. No request bodies, secrets or tenant identifiers.',
  })
  @ApiProduces(METRICS_CONTENT_TYPE)
  @ApiOkResponse({ description: 'Prometheus text exposition format.', schema: { type: 'string' } })
  getMetrics(): string {
    return this.metrics.render();
  }
}
