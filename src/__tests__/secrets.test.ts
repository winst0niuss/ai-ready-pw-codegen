import { describe, expect, it } from 'vitest';
import { SecretRedactor, isSecretField, maskSecretInCode } from '../utils/secrets';

describe('isSecretField', () => {
  it('trusts the secret flag set by target-element', () => {
    expect(isSecretField({ secret: true, attributes: { type: 'text' } })).toBe(true);
  });

  it('ignores regular fields and missing targets', () => {
    expect(isSecretField({ attributes: { type: 'password' } })).toBe(false);
    expect(isSecretField({ missing: true })).toBe(false);
    expect(isSecretField(null)).toBe(false);
  });
});

describe('maskSecretInCode', () => {
  it('masks single- and double-quoted literals', () => {
    expect(maskSecretInCode("await page.getByLabel('Пароль').fill('s3cret');", 's3cret'))
      .toBe("await page.getByLabel('Пароль').fill('***');");
    expect(maskSecretInCode('page.fill("#p", "s3cret")', 's3cret')).toBe('page.fill("#p", "***")');
  });

  it('handles quotes and backslashes escaped by codegen', () => {
    expect(maskSecretInCode("fill('it\\'s\\\\ok')", "it's\\ok")).toBe("fill('***')");
  });

  it('masks short secrets without touching other code', () => {
    expect(maskSecretInCode("getByTestId('pin-1').fill('1')", '1')).toBe("getByTestId('pin-1').fill('***')");
  });
});

describe('SecretRedactor', () => {
  it('keeps only the latest value of an updated action', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:3', 'pas');
    redactor.remember('field:3', 'password1');

    expect(redactor.redactString('pas is a prefix')).toBe('pas is a prefix');
    expect(redactor.redactString('login=user&pwd=password1')).toBe('login=user&pwd=***');
  });

  it('redacts partially typed values in telemetry, but only as whole words', () => {
    const redactor = new SecretRedactor();
    for (const value of ['Summ', 'Summer2', 'Summer2026']) redactor.remember('field:1', value);

    expect(redactor.redactTelemetry([{ url: '/check?pw=Summ&x=1', text: 'typed Summer2' }]))
      .toEqual([{ url: '/check?pw=***&x=1', text: 'typed ***' }]);
    expect(redactor.redactTelemetry(['Summary of Summer2026'])).toEqual(['Summary of ***']);
  });

  it('does not mistake a field name for a partially typed password', () => {
    const redactor = new SecretRedactor();
    for (const value of ['password', 'password1']) redactor.remember('field:1', value);

    expect(redactor.redactTelemetry(['login=bob&password=password1', '{"password":"password1"}', '{"password": "password"}']))
      .toEqual(['login=bob&password=***', '{"password":"***"}', '{"password": "***"}']);
  });

  it('keeps page markup intact when a partially typed password matches an ordinary word', () => {
    const redactor = new SecretRedactor();
    for (const value of ['admin', 'admin123', 'password', 'password1']) redactor.remember('field:1', value);

    expect(redactor.redact({ attributes: { type: 'password' }, text: 'admin panel' }))
      .toEqual({ attributes: { type: 'password' }, text: 'admin panel' });
    // Снимок мог быть снят посреди ввода — значение поля в нём всё же скрываем
    expect(redactor.redactString('- textbox "Password": admin\n- text: admin'))
      .toBe('- textbox "Password": ***\n- text: admin');
  });

  it('does not cut an ordinary word that starts with the current value', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 'admi');

    expect(redactor.redactString(".fill('admin')")).toBe(".fill('admin')");
  });

  it('redacts form-encoded and JSON-escaped forms of a secret', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 'Zx9!k "Q\\7');

    expect(redactor.redactString(new URLSearchParams({ login: 'bob', password: 'Zx9!k "Q\\7' }).toString()))
      .toBe('login=bob&password=***');
    expect(redactor.redactString(JSON.stringify({ p: 'Zx9!k "Q\\7' }))).toBe('{"p":"***"}');
  });

  it('redacts nested JSON bodies and console entries', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 's3cret!');

    expect(redactor.redact({ user: 'admin', auth: { password: 's3cret!' }, list: ['x s3cret! y'] }))
      .toEqual({ user: 'admin', auth: { password: '***' }, list: ['x *** y'] });
    expect(redactor.redact([{ level: 'log', text: 'pwd=s3cret!' }])).toEqual([{ level: 'log', text: 'pwd=***' }]);
  });

  it('redacts the URL-encoded form of a secret', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 'p@ss word');

    expect(redactor.redactString('password=p%40ss%20word')).toBe('password=***');
  });

  it('replaces short secrets only on exact match', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', '123');

    expect(redactor.redact({ password: '123', id: 'order-12345', count: 123 }))
      .toEqual({ password: '***', id: 'order-12345', count: 123 });
  });

  it('masks a short secret as a whole field value in ariaSnapshot', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', '1$');

    expect(redactor.redactString('- textbox "Логин": 1$5\n- textbox "Пароль": 1$\n- text: 1$'))
      .toBe('- textbox "Логин": 1$5\n- textbox "Пароль": ***\n- text: 1$');
  });

  it('masks short and partially typed values in every ariaSnapshot textbox form', () => {
    const redactor = new SecretRedactor();
    for (const value of ['1', '12', '123']) redactor.remember('field:1', value);

    // Так Playwright пишет поле с именем, без имени и с двоеточием в имени
    expect(redactor.redactString('- textbox "P": "123"\n  - textbox: "12"\n- \'textbox "a: b"\': "123"\n- spinbutton "Qty": "1"'))
      .toBe('- textbox "P": ***\n  - textbox: ***\n- \'textbox "a: b"\': ***\n- spinbutton "Qty": "1"');
  });

  it('redacts a page URL only after the path', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 'admin');

    expect(redactor.redactUrl('http://app.test/admin/done?login=bob&password=admin#admin'))
      .toBe('http://app.test/admin/done?login=bob&password=***#***');
    expect(redactor.redactUrl('http://app.test/admin')).toBe('http://app.test/admin');
  });

  it('keeps the secret when the field is cleared', () => {
    const redactor = new SecretRedactor();
    redactor.remember('field:1', 's3cret!');
    redactor.remember('field:1', '');

    expect(redactor.redactString('s3cret!')).toBe('***');
  });

  it('returns values unchanged when nothing is remembered', () => {
    const value = { password: 'secret' };
    expect(new SecretRedactor().redact(value)).toBe(value);
  });
});
