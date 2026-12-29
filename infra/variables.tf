variable "region" {
  type    = string
  default = "us-east-2"
}

variable "profile" {
  description = "dev, standard or regulated. dev is only for made-up data."
  type        = string
  default     = "dev"
}

variable "image" {
  description = "Container image to run, including its tag or digest."
  type        = string
}

variable "staff_email" {
  description = "Sign-in email of the first staff account."
  type        = string
  default     = "staff@clinic.example"
}

variable "domain" {
  description = "Hostname and Route 53 zone, for HTTPS. Required for standard and regulated."
  type        = object({ name = string, zone_id = string })
  default     = null
}

variable "alert_email" {
  type    = string
  default = null
}

variable "overrides" {
  description = "Replaces single values from the profile."
  type        = any
  default     = {}
}
