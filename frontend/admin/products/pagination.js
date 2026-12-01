export function createProductPaginationModel(pagination = {}, itemCount = 0, defaultPageSize = 10) {
  const totalItems = Math.max(0, Number(pagination.totalItems ?? pagination.total ?? itemCount) || 0);
  const pageSize = Math.max(1, Number(pagination.limit ?? pagination.pageSize ?? defaultPageSize) || defaultPageSize);
  const calculatedPages = Math.ceil(totalItems / pageSize);
  const totalPages = Math.max(1, calculatedPages);
  const requestedPage = Math.max(1, Number(pagination.page) || 1);
  const page = Math.min(requestedPage, totalPages);

  return { page, pageSize, totalItems, totalPages, hasPreviousPage: page > 1, hasNextPage: page < totalPages };
}
