import { Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/**
 * Static page markup is authored in this repo (never user input) and uses inline style="..." with CSS variables,
 * exactly like the live store's dangerouslySetInnerHTML. Angular's default sanitizer strips those style attributes.
 */
@Pipe({ name: 'trustHtml', standalone: true })
export class TrustHtmlPipe implements PipeTransform {
  constructor(private san: DomSanitizer) {}
  transform(html: string): SafeHtml { return this.san.bypassSecurityTrustHtml(html || ''); }
}
