const contractPath = /^\/admin\/(?:sign\/\?contract=|\?quote=)[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/;

export function managerContractPath(value) {
  return typeof value === 'string' && contractPath.exec(value)?.[0] === value ? value : '';
}

export function managerLoginPath(next) {
  const path = managerContractPath(next);
  return '/admin/login' + (path ? '?next=' + encodeURIComponent(path) : '');
}
