# SR&C VPC foundation template

`vpc-foundation.yaml` is a CloudFormation template for recreating the foundational network used by the `Sr-care-intex-staging-2` Elastic Beanstalk environment.

## Layout represented

- VPC CIDR: `10.20.0.0/16`, which does not overlap the IS 404 lab VPC at `10.10.0.0/16`.
- Two public subnets: `10.20.0.0/24` and `10.20.1.0/24`, in separate Availability Zones.
- Both subnets use the same public route table, with a default route through an Internet Gateway.
- Public IPv4 assignment is enabled on the subnets, matching the current Beanstalk environment's public EC2 IP setting.
- A load-balancer security group allows inbound TCP 80 and 443. An instance security group allows inbound TCP 80 only from that load-balancer group.
- No NAT Gateway is created. The current environment uses public subnets and public instance IPs; a NAT Gateway would add cost and would change the topology being emulated.

The Availability Zone names are selected dynamically from the first two AZs available in the deployment Region. In the current Ohio environment these correspond to the two subnets used by Beanstalk (`us-east-2a` and `us-east-2b`).

## Scope and use

This template creates a **new VPC** when deployed. It does not import or change the existing VPC, and it does not create the Elastic Beanstalk environment, load balancer, EC2 instances, ACM certificate, Cloudflare records, or database. The security groups are foundational examples to use when building a new environment; Elastic Beanstalk currently manages its own environment security groups.

To try it, open CloudFormation in the intended Region (currently `us-east-2`), choose **Create stack → With new resources → Upload a template file**, select `vpc-foundation.yaml`, review the proposed resources, then create the stack. The stack outputs the VPC, subnet, route table, Internet Gateway, and security group IDs. Do not deploy it into the existing environment expecting it to replace or adopt the current VPC.

The stack creates no NAT Gateway or other hourly-billed compute resource. If you create a test stack, delete it when you are done so its network resources do not remain in the account.
