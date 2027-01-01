import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  Injectable,
  Input,
  OnInit,
  ViewChild,
  input,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createComponent } from './testing';

@Injectable({ providedIn: 'root' })
class Service {}

@Directive({
  standalone: true,
  selector: '[jscInjectedInput]',
})
class InjectedDirective {
  value = input.required<string>();

  // eslint-disable-next-line @angular-eslint/prefer-inject
  constructor(private _service: Service) {}
}

describe('swc-angular-plugin: directive inputs', () => {
  it('should set and update signal inputs on a directive', () => {
    @Directive({
      standalone: true,
      selector: '[jscSignalInput]',
    })
    class SignalInputDirective {
      value = input('default');
    }

    @Component({
      standalone: true,
      imports: [SignalInputDirective],
      template: `<div jscSignalInput [value]="value()"></div>`,
    })
    class Container {
      value = signal('initial');
      @ViewChild(SignalInputDirective) directive!: SignalInputDirective;
    }

    const fixture = TestBed.createComponent(Container);
    fixture.detectChanges();

    expect(fixture.componentInstance.directive.value()).toBe('initial');

    fixture.componentInstance.value.set('updated');
    fixture.detectChanges();

    expect(fixture.componentInstance.directive.value()).toBe('updated');
  });

  it('should set signal and decorator inputs on a directive applied to an ng-template', () => {
    const seen: Array<{ key: string; key2: string }> = [];

    @Directive({
      standalone: true,
      selector: '[jscTemplateInput]',
    })
    class TemplateInputDirective implements OnInit {
      readonly key = input<string>('');
      @Input() key2 = '';

      ngOnInit() {
        seen.push({ key: this.key(), key2: this.key2 });
      }
    }

    @Component({
      standalone: true,
      imports: [TemplateInputDirective, NgTemplateOutlet],
      template: `
        <ng-template #template jscTemplateInput key="aaa" key2="bbb">
          test template
        </ng-template>
        <ng-container [ngTemplateOutlet]="template" />
      `,
    })
    class Container {}

    createComponent(Container);

    expect(seen).toEqual([{ key: 'aaa', key2: 'bbb' }]);
  });

  it('should update a signal input on a directive applied to an ng-template', () => {
    @Directive({
      standalone: true,
      selector: '[jscTemplateInput]',
    })
    class TemplateInputDirective {
      readonly key = input<string>('');
    }

    @Component({
      standalone: true,
      imports: [TemplateInputDirective, NgTemplateOutlet],
      template: `
        <ng-template #template jscTemplateInput [key]="key()">
          test template
        </ng-template>
        <button (click)="key.set('updated')">update</button>
        <ng-container [ngTemplateOutlet]="template" />
      `,
    })
    class Container {
      key = signal('initial');
      @ViewChild(TemplateInputDirective) directive!: TemplateInputDirective;
    }

    const { fixture, nativeElement } = createComponent(Container);

    expect(fixture.componentInstance.directive.key()).toBe('initial');

    nativeElement.querySelector('button')?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.directive.key()).toBe('updated');
  });

  it('should still set decorator inputs on a directive', () => {
    @Directive({
      standalone: true,
      selector: '[jscDecoratorInput]',
    })
    class DecoratorInputDirective {
      @Input() value = 'default';
    }

    @Component({
      standalone: true,
      imports: [DecoratorInputDirective],
      template: `<div jscDecoratorInput [value]="value()"></div>`,
    })
    class Container {
      value = signal('initial');
      @ViewChild(DecoratorInputDirective)
      directive!: DecoratorInputDirective;
    }

    const fixture = TestBed.createComponent(Container);
    fixture.detectChanges();

    expect(fixture.componentInstance.directive.value).toBe('initial');

    fixture.componentInstance.value.set('updated');
    fixture.detectChanges();

    expect(fixture.componentInstance.directive.value).toBe('updated');
  });

  it('should set signal inputs on a directive when the constructor has parameter properties', () => {
    @Component({
      standalone: true,
      selector: 'jsc-host',
      imports: [InjectedDirective],
      template: `<div jscInjectedInput [value]="value()"></div>`,
    })
    class Host {
      value = signal('initial');
      @ViewChild(InjectedDirective)
      directive!: InjectedDirective;
    }

    const { fixture } = createComponent(Host);

    expect(fixture.componentInstance.directive.value()).toBe('initial');
  });
});
