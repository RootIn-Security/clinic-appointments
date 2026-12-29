output "url" {
  value = module.app.url
}

output "staff_password_secret" {
  description = "Where to read the first staff account's password."
  value       = aws_secretsmanager_secret.app["STAFF_PASSWORD"].name
}

output "log_group" {
  value = module.app.log_group_name
}
