const officeTime = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow',
});
export const formatOfficeTime = (value: string) => officeTime.format(new Date(value)) + ' (МСК)';
